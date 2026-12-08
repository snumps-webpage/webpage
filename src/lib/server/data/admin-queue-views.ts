import type {
  Application,
  Member,
  SeminarRequest,
  StudyRequest,
} from "./schemas";
import type { AdminMembershipApplicationItem } from "$lib/domain/admin-dashboard";
import type { AdminSeminarRequestItem } from "$lib/domain/admin-seminars";
import type { AdminStudyRequestItem } from "$lib/domain/studies";
import { externalHref } from "$lib/domain/links";
import { assetUrl } from "$lib/server/public/archive";
import { getDirectorySummaries, type MemberSummary } from "./directory";
import {
  speakerContacts,
  speakerDisplay,
  speakerLine,
} from "$lib/domain/speakers";
import { formerIds, type PickerMember } from "$lib/domain/recorded-people";

/**
 * Admin queue projections shared by the dashboard load, the per-domain
 * review pages, and the /api/admin polling endpoints — one mapping per
 * queue so the three consumers can never drift apart.
 */

export function memberSummaryById(
  members: Member[],
): Map<string, MemberSummary> {
  return new Map(
    members.map((m) => [
      m.id,
      { id: m.id, name: m.name, department: m.department },
    ]),
  );
}

export type MemberSummaryMap = ReadonlyMap<string, MemberSummary>;

/**
 * S9: 표시용 이름·학과 맵 — 이주된 요청의 requester/presenter id는 legacy
 * id일 수 있어 통합 디렉터리로 해석한다(data/directory.ts, 표가 바뀌기
 * 전까지 같은 Map을 재사용).
 */
export const directorySummaryIndex = getDirectorySummaries;

const UNKNOWN_MEMBER = { id: "", name: "알 수 없음", department: "" };

/**
 * 기록 편집기의 명단 밖 기록된 사람(옛 회원·탈퇴 회원) — 이름을 붙여 체크된
 * 채로 보여 주고 저장 때 보존한다(domain/recorded-people, D-000047~49).
 */
export function formerPeople(
  recordedIds: readonly string[],
  pickers: readonly Pick<PickerMember, "id" | "legacyMemberId">[],
  summaries: MemberSummaryMap,
) {
  return formerIds(recordedIds, pickers).map(
    (id) => summaries.get(id) ?? { ...UNKNOWN_MEMBER, id },
  );
}

export function adminApplicationItem(
  a: Application,
): AdminMembershipApplicationItem {
  return {
    id: a.id,
    name: a.name,
    email: a.email,
    phone: a.phone,
    department: a.department,
    studentId: a.studentId,
    background: a.background,
    // The table holds only unprocessed rows; consent is given at submission.
    consentAt: a.createdAt,
    submittedAt: a.createdAt,
    canApprove: true,
    canReject: true,
  };
}

/**
 * The queue order all three admin queues owe (FRONTEND-DECISIONS §3-5):
 * oldest pending request first. Compares instants — `createdAt` carries an
 * offset, so a string compare can put a +09:00 row after a +00:00 one that is
 * actually later.
 */
export function byCreatedAtAsc(
  a: { createdAt: string },
  b: { createdAt: string },
): number {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt);
}

export function adminSeminarRequestItem(
  r: SeminarRequest,
  members: MemberSummaryMap,
): AdminSeminarRequestItem {
  return {
    id: r.id,
    // The kind the requester chose; requests from before the form asked it
    // (null) read as 비정기. The reviewer can still change the label in the
    // UI (informational only).
    kind: r.kind ?? "irregular",
    title: r.title,
    description: r.description,
    prerequisites: r.prerequisites,
    duration: r.duration,
    preferredTiming: r.preferredTiming,
    attachmentUrl: externalHref(r.attachment),
    posterUrl: r.posterKey ? assetUrl(r.posterKey) : null,
    speakerLine: speakerLine(speakerDisplay(r, (id) => members.get(id)?.name)),
    contacts: speakerContacts(r, (id) => members.get(id)?.name),
    requester: members.get(r.requesterId) ?? {
      ...UNKNOWN_MEMBER,
      id: r.requesterId,
    },
    createdAt: r.createdAt,
    canApprove: true,
    canReject: true,
  };
}

export function adminStudyRequestItem(
  r: StudyRequest,
  members: MemberSummaryMap,
): AdminStudyRequestItem {
  return {
    id: r.id,
    title: r.title,
    textbook: r.textbook,
    description: r.description,
    semester: r.semester,
    requester: members.get(r.requesterId) ?? {
      ...UNKNOWN_MEMBER,
      id: r.requesterId,
    },
    status: r.status,
    createdAt: r.createdAt,
    canWithdraw: false,
    canApprove: true,
    canReject: true,
  };
}

/** A stored s3Key rendered as an editor file row. Its size is not tracked:
 *  null, never 0, so the editor shows no size rather than "0.0 KB". */
export function contentFileFromKey(key: string, kind: "pdf" | "image") {
  const name = key.slice(key.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const rawExt = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const imageSubtype = rawExt === "jpg" || rawExt === "" ? "jpeg" : rawExt;
  return {
    id: key,
    name,
    kind,
    url: null as string | null,
    contentType: kind === "pdf" ? "application/pdf" : `image/${imageSubtype}`,
    size: null,
  };
}
