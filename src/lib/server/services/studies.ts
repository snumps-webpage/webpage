import { AppError } from "$lib/server/core/errors";
import { newId, randomToken } from "$lib/server/core/id";
import { isKstInstant, nowKstIso } from "$lib/server/core/time";
import { getTable, mutate } from "$lib/server/data/tables";
import { getDirectoryIndex } from "$lib/server/data/directory";
import type { AuthenticatedActor } from "$lib/server/core/actor";
import { currentTerm } from "$lib/server/core/semester";
import { callFlow, type FlowResult } from "$lib/server/data/flows";
import {
  StudyRequestSchema,
  type Event,
  type Study,
  type StudyRequest,
} from "$lib/server/data/schemas";
import { effectiveStatus } from "./events";

/**
 * Study lifecycle (API-SPEC §6 / BE-47~51): proposal → approval → recruiting
 * → sessions → attendance, plus the two-phase organizer handover.
 * Session idempotency key is the composite `<studyId>:<date>`.
 */

// ---- proposals (STU-01) -----------------------------------------------------

export async function submitStudyRequest(input: {
  title: string;
  textbook: string;
  description: string;
  semester: string;
  requesterId: string;
}): Promise<StudyRequest> {
  const row: StudyRequest = {
    id: newId(),
    ...input,
    status: "pending",
    createdAt: nowKstIso(),
  };
  await mutate("study-requests", (rows) => [...rows, row]);
  return row;
}

export async function withdrawStudyRequest(
  id: string,
  memberId: string,
): Promise<void> {
  await mutate("study-requests", (rows) => {
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) throw new AppError("NOT_FOUND");
    if (rows[idx].requesterId !== memberId) throw new AppError("FORBIDDEN");
    if (rows[idx].status !== "pending") throw new AppError("CONFLICT");
    rows[idx] = { ...rows[idx], status: "withdrawn" };
    return rows;
  });
}

/** ADM-16: approval creates the study with the requester as organizer. */
export async function approveStudy(
  id: string,
  actor: AuthenticatedActor,
): Promise<StudyRequest> {
  // The study and the request's flip in one transaction, judged on the
  // request as it is now (flow_approve_study_request).
  const { request } = await callFlow<FlowResult & { request: unknown }>(
    "flow_approve_study_request",
    { id, studyId: newId(), actor },
  );
  return StudyRequestSchema.parse(request);
}

/** Found and judged on the stored row (not the cache), like the withdrawal. */
export async function rejectStudy(
  id: string,
  actor: AuthenticatedActor,
): Promise<StudyRequest> {
  const { request } = await callFlow<FlowResult & { request: unknown }>(
    "flow_reject_study_request_authorized",
    { id, actor },
  );
  return StudyRequestSchema.parse(request);
}

// ---- participation (STU-02 / STU-04) ---------------------------------------

/** The flows raise these DETAILs for the same refusal (flow_*_study_session). */
const CLOSED_STUDY_MESSAGES = {
  "study-finished": "종료된 스터디는 수정할 수 없습니다.",
  "study-cancelled": "취소된 스터디는 수정할 수 없습니다.",
} as const;

/** Only resource IDs cross the final boundary; display snapshots carry no grant. */
async function studyMutation(
  studyId: string,
  op: string,
  actor: AuthenticatedActor,
  values: Record<string, unknown> = {},
): Promise<void> {
  await callFlow(
    "flow_study_mutation",
    { ...values, studyId, op, actor, term: currentTerm(), at: nowKstIso() },
    {
      messages: {
        ...CLOSED_STUDY_MESSAGES,
        "study-transition": "해당 상태로 바꿀 수 없습니다.",
        "session-cancelled": "취소된 회차에는 출석을 기록할 수 없습니다.",
      },
    },
  );
}
export async function joinStudy(
  studyId: string,
  memberId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "join", actor, { memberId });
}
export async function leaveStudy(
  studyId: string,
  memberId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "leave", actor, { memberId });
}
export async function acceptParticipant(
  studyId: string,
  memberId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "approve-participant", actor, { memberId });
}
export async function removeParticipant(
  studyId: string,
  memberId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "remove", actor, { memberId });
}
export async function setStudyStatus(
  studyId: string,
  status: Study["status"],
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "status", actor, { status });
}

// ---- sessions (STU-03 / STU-06 / BE-49) -------------------------------------

/**
 * Creates the activity+event pair for one session — one transaction
 * (flow_create_study_session). Idempotent on the composite key, so a repeated
 * click returns the same session; the session number is taken under the lock,
 * so two sessions created at once never share one. A cancelled session holds
 * its slot forever (review M2) — refused visibly, pick a different datetime.
 * A closed study is refused under the lock (#4/#20, audit LB31-2).
 */
export async function createStudySession(
  study: Study,
  dateIso: string,
  opts: { title?: string; autoGenerated: boolean },
  actor: AuthenticatedActor,
): Promise<Event> {
  // The flow stores this date on the activity and the event with no zod
  // gate — a value the schema refuses would make both tables unreadable.
  if (!isKstInstant(dateIso)) throw new AppError("VALIDATION_FAILED");
  const { event } = await callFlow<FlowResult & { event: Event }>(
    "flow_create_study_session",
    {
      studyId: study.id,
      actor,
      term: currentTerm(),
      date: dateIso,
      title: opts.title ?? "",
      autoGenerated: opts.autoGenerated,
      activityId: newId(),
      eventId: newId(),
      pathId: randomToken(),
      attendCode: randomToken(),
    },
    {
      messages: {
        ...CLOSED_STUDY_MESSAGES,
        "session-slot-cancelled":
          "취소된 회차와 같은 일시입니다. 다른 일시를 선택해 주세요.",
      },
    },
  );
  return event;
}

/**
 * Corrects a session's title and/or start. The event and its activity move
 * together (flow_update_study_session) — archives and term grouping key off
 * the ACTIVITY's date (review M5). The composite key keeps the ORIGINAL date
 * on purpose: the old slot stays consumed, a session at the new datetime is
 * a different slot. A cancelled session is refused — terminal, like its slot
 * — and so is any session of a closed study (#4/#20, audit LB31-2);
 * attendance on it stays correctable (saveStudyAttendance).
 */
export async function updateSession(
  studyId: string,
  eventId: string,
  patch: { title?: string; dateIso?: string },
  actor: AuthenticatedActor,
): Promise<void> {
  // stored by the flow without a zod gate (see createStudySession)
  if (patch.dateIso !== undefined && !isKstInstant(patch.dateIso)) {
    throw new AppError("VALIDATION_FAILED");
  }
  await callFlow(
    "flow_update_study_session",
    {
      studyId,
      actor,
      term: currentTerm(),
      eventId,
      title: patch.title ?? "",
      date: patch.dateIso ?? "",
    },
    {
      messages: {
        ...CLOSED_STUDY_MESSAGES,
        "study-transition": "해당 상태로 바꿀 수 없습니다.",
        "session-cancelled": "취소된 회차는 정정할 수 없습니다.",
      },
    },
  );
}

/** Cancelled is terminal — distinct from expired, never re-activatable. */
export async function cancelSession(
  studyId: string,
  eventId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "cancel-session", actor, { eventId });
}

// ---- organizer handover (STU-07 / BE-50) ------------------------------------

/**
 * Who may organize a study: a member on the roster who is not withdrawing. A
 * ghost or grace-period member as sole organizer leaves the study
 * unmanageable (review M6). This read helper grants no write authority;
 * mutations enforce current eligibility in the SQL transaction.
 */
export async function assertOrganizerCandidates(
  memberIds: readonly string[],
): Promise<void> {
  const members = await getTable("members");
  for (const id of memberIds) {
    const member = members.find((m) => m.id === id);
    if (!member || member.status === "withdrawn")
      throw new AppError("VALIDATION_FAILED");
  }
}

/**
 * The study after `to` takes it over: the sole organizer, also a participant
 * (the organizer is on the attendance sheet like the approve flow's
 * requester), no proposal left in flight, the handover recorded. This pure
 * helper grants no authority; stored handovers use app_study_handover.
 */
export function handOver(
  study: Study,
  to: string,
  { byAdmin }: { byAdmin: boolean },
): Study {
  return {
    ...study,
    organizerIds: [to],
    pendingTransfer: null,
    participantIds: study.participantIds.includes(to)
      ? study.participantIds
      : [...study.participantIds, to],
    transferHistory: [
      ...study.transferHistory,
      { from: study.organizerIds[0] ?? "", to, at: nowKstIso(), byAdmin },
    ],
  };
}

export async function proposeTransfer(
  studyId: string,
  _organizerId: string,
  toMemberId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "propose-transfer", actor, {
    memberId: toMemberId,
  });
}
export async function cancelTransfer(
  studyId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "cancel-transfer", actor);
}
export async function acceptTransfer(
  studyId: string,
  memberId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "accept-transfer", actor, { memberId });
}
export async function declineTransfer(
  studyId: string,
  memberId: string,
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "decline-transfer", actor, { memberId });
}

// ---- attendance (STU-05 / BE-51) --------------------------------------------

/** Session×participant attendance sheet for the organizer. */
export async function getAttendanceSheet(study: Study) {
  const [events, activities, memberById] = await Promise.all([
    getTable("events"),
    getTable("activities"),
    getDirectoryIndex(), // 표시용 — 이주된 스터디의 participantIds는 legacy id
  ]);
  const activityById = new Map(activities.map((a) => [a.id, a]));

  const sessions = events
    .filter((e) => e.studyId === study.id && e.status !== "cancelled")
    .sort((a, b) => (a.sessionNo ?? 0) - (b.sessionNo ?? 0))
    .map((e) => ({
      eventId: e.id,
      sessionNo: e.sessionNo,
      title: e.title,
      date: e.date.start,
      status: effectiveStatus(e),
      attendPath: `/events/${e.pathId}/${e.attendCode}`,
      attendeeIds: activityById.get(e.activityId)?.attendeeIds ?? [],
    }));

  const participants = study.participantIds.map((id) => ({
    id,
    name: memberById.get(id)?.name ?? "Unknown",
    department: memberById.get(id)?.department ?? "",
  }));

  return { sessions, participants };
}

/**
 * Same merge rule as the presenter save — walk-ins survive (§6-6). Open on a
 * closed study on purpose: attendance gets corrected after the end (#4/#20).
 */
export async function saveStudyAttendance(
  studyId: string,
  eventId: string,
  selectedIds: string[],
  actor: AuthenticatedActor,
): Promise<void> {
  await studyMutation(studyId, "attendance", actor, { eventId, selectedIds });
}
