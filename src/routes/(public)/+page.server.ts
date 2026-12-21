import { requireActor } from "$lib/server/auth-guards";
import { dev } from "$app/environment";
import { fail } from "@sveltejs/kit";
import { handleUserAction, requireCapability } from "$lib/server/auth-guards";
import { getDirectoryIndex } from "$lib/server/data/directory";
import { CAPABILITIES, hasCapability } from "$lib/server/core/capabilities";
import { resolveDevPreviewRole } from "$lib/server/dev-preview";
import { getTable } from "$lib/server/data/tables";
import { updateOwnProfile } from "$lib/server/services/member-self";
import { getMemberVisibleEvents } from "$lib/server/services/visibility";
import { getPrivateInfoOf } from "$lib/server/data/repos";
import { hiddenActivityIdsOf } from "$lib/domain/activity-visibility";
import { compareSemesters } from "$lib/domain/semester-order";
import {
  applyToEvent,
  cancelEventApplication,
  isOpenForApplication,
  isSeminarType,
} from "$lib/server/services/events";
import { seminarRequestView } from "$lib/server/data/views";
import { currentTerm, termRange } from "$lib/server/core/semester";
import { AppError } from "$lib/server/core/errors";
import { formatPhoneForDisplay } from "$lib/utils";
import { termLabel, termOfDateString } from "$lib/domain/term";
import {
  dashboardEventIdSchema,
  dashboardProfileInputSchema,
  dashboardProfileIssues,
  type DashboardActivityItem,
  type DashboardProfile,
  type DashboardStanding,
  type DashboardTodayItem,
} from "$lib/domain/dashboard";
import { formText } from "$lib/domain/form-data";
import { REGULAR_RECORD_THRESHOLD } from "$lib/domain/member-activity";
import type { PublicRecentSeminar } from "$lib/domain/public-content";
import {
  archiveList,
  recentPublicSeminars,
} from "$lib/server/public/archive-lists";
import { memberActivityIndex } from "$lib/server/public/member-activity";
import { todayCheckIns } from "$lib/server/services/dashboard-today";
import type {
  Activity,
  Event,
  RequestStatus,
  StudyStatus,
} from "$lib/server/data/schemas";
import type { PageServerLoad } from "./$types";
import { acceptTransfer, declineTransfer } from "$lib/server/services/studies";

/** The streamed member-dashboard payload (FUNCTIONAL-SPEC MEM-04·05, EVT-02·03, STU-07). */
export type DashboardData = {
  /** The ledger's rows, in the shape the apply/cancel answer carries (audit LC07-1). */
  activities: DashboardActivityItem[];
  seminarRequests: {
    id: string;
    title: string;
    status: RequestStatus | "cancelled";
    submittedAt: string;
  }[];
  myStudies: {
    id: string;
    title: string;
    semester: string;
    status: StudyStatus;
    role: "organizer" | "participant" | "pending";
  }[];
  pendingTransfers: {
    studyId: string;
    title: string;
    fromMemberName: string;
    requestedAt: string;
  }[];
  myAttendanceStats: { total: number; attended: number };
  /** 오늘(KST) 체크인할 수 있는 출석 이벤트 — 없으면 빈 배열(카드 없음). */
  today: DashboardTodayItem[];
  /** 회칙 지위와 활동 기록 수 — 회원 행이 없으면 null. */
  standing: DashboardStanding | null;
  profile: DashboardProfile;
  semesters: string[];
  generatedAt: string;
};

/** EVT-02·03: one member's participation state for one activity row. */
function participationState(
  activity: Activity,
  event: Event | undefined,
  myIds: ReadonlySet<string>,
  memberId: string,
  now: Date,
  mayParticipate: boolean,
) {
  const attended = activity.attendeeIds.some((id) => myIds.has(id));
  const isApplied = event?.applicantIds.includes(memberId) ?? false;
  const started = event ? new Date(event.date.start) <= now : true;
  return {
    attended,
    isApplied,
    // The service's own rule, not a copy — a lazily-expired event must not
    // advertise an apply button it will reject (review low-16, audit LB20-3).
    // Same for a member without PARTICIPATE (alumni, unregistered): the
    // action 403s.
    canApply: mayParticipate && !!event && isOpenForApplication(event, now),
    pendingAttendance:
      isApplied && started && !attended && isSeminarType(activity.type),
  };
}

/**
 * One ledger row. The load and the apply/cancel answer both build it here: the
 * ledger swaps a loaded row for the answered one, so the two must agree field
 * for field (audit LC07-1).
 */
function ledgerRow(
  activity: Activity,
  semester: string,
  eventId: string | null,
  participation: ReturnType<typeof participationState>,
): DashboardActivityItem {
  return {
    id: activity.id,
    title: activity.title,
    type: activity.type,
    startsAt: activity.date.start,
    semester,
    detailUrl: null,
    eventId,
    ...participation,
  };
}

/**
 * The ledger keeps its rows in local state and replaces one only from the
 * action result (DashboardOperationResult) — so apply/cancel must answer with
 * the row as it now stands, read back after the write.
 */
async function ledgerRowFor(
  eventId: string,
  memberId: string,
): Promise<DashboardActivityItem> {
  const [events, activities, members] = await Promise.all([
    getTable("events"),
    getTable("activities"),
    getTable("members"),
  ]);
  const event = events.find((e) => e.id === eventId);
  const activity = event && activities.find((a) => a.id === event.activityId);
  if (!event || !activity) throw new AppError("NOT_FOUND");
  const legacyId =
    members.find((m) => m.id === memberId)?.legacyMemberId ?? null;
  const myIds = new Set([memberId, ...(legacyId ? [legacyId] : [])]);
  return ledgerRow(
    activity,
    termOfDateString(activity.date.start),
    event.id,
    // Only reached after requireCapability(PARTICIPATE) passed.
    participationState(activity, event, myIds, memberId, new Date(), true),
  );
}

/**
 * Checked BEFORE the write: an apply that succeeds and then cannot build its
 * answer would report 404 for a change it already made. Member-visible events
 * only — cancelled ones and those on a hidden seminar's activity do not exist
 * for members (services/visibility.ts).
 */
async function assertLedgerTarget(eventId: string): Promise<void> {
  const [events, activities] = await Promise.all([
    getMemberVisibleEvents(),
    getTable("activities"),
  ]);
  const event = events.find((e) => e.id === eventId);
  if (!event || !activities.some((a) => a.id === event.activityId)) {
    throw new AppError("NOT_FOUND");
  }
}

/**
 * 게스트 첫 화면의 최근 세미나 — 공개 아카이브와 같은 기준(archive-lists.ts).
 * 읽기에 실패하면 섹션만 빠지고 첫 화면은 그대로 열린다.
 */
async function guestRecentSeminars(): Promise<PublicRecentSeminar[]> {
  const { items } = await archiveList("recent-seminars", () =>
    recentPublicSeminars(4),
  );
  return items;
}

function buildDevDashboardPreview(semesterKey: string): DashboardData {
  const today = new Date();
  const toDate = (offsetDays: number) =>
    new Date(today.getTime() + offsetDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

  const activities: DashboardData["activities"] = [
    {
      id: "preview-activity-1",
      title: "조합론 세미나",
      startsAt: toDate(-9),
      type: "세미나",
      attended: true,
      detailUrl: "https://example.com/preview/seminar-1",
      semester: semesterKey,
      eventId: null,
      isApplied: false,
      canApply: false,
      pendingAttendance: false,
    },
    {
      id: "preview-activity-2",
      title: "기하학 문제풀이",
      startsAt: toDate(-4),
      type: "문제 풀이",
      attended: false,
      detailUrl: "https://example.com/preview/geometry",
      semester: semesterKey,
      eventId: null,
      isApplied: false,
      canApply: false,
      pendingAttendance: false,
    },
    {
      id: "preview-activity-3",
      title: "수리논리 학습회",
      startsAt: toDate(-1),
      type: "스터디",
      attended: true,
      detailUrl: "https://example.com/preview/logic",
      semester: semesterKey,
      eventId: null,
      isApplied: false,
      canApply: false,
      pendingAttendance: false,
    },
  ];

  return {
    activities,
    seminarRequests: [
      {
        id: "preview-req-1",
        status: "pending",
        title: "대수적 위상수학 입문",
        submittedAt: new Date(
          today.getTime() - 6 * 24 * 60 * 60 * 1000,
        ).toISOString(),
      },
    ],
    myStudies: [],
    pendingTransfers: [],
    today: [
      {
        eventId: "preview-event-today",
        title: "Topological String Field Theory",
        type: "세미나",
        startsAt: new Date(today.getTime() + 60 * 60 * 1000).toISOString(),
        kind: "regular",
        location: "27동 220호",
        sessionNo: null,
        speakerLine: "미리보기 발표자",
        checkInPath: "/events/preview/preview",
      },
    ],
    standing: {
      standing: "associate",
      records: 2,
      threshold: REGULAR_RECORD_THRESHOLD,
    },
    myAttendanceStats: {
      total: activities.length,
      attended: activities.filter((activity) => activity.attended).length,
    },
    profile: {
      name: "미리보기 회원",
      department: "수리과학부",
      email: "preview@snu.ac.kr",
      phone: "010-1234-5678",
      background: "대수학, 해석학, 조합론에 관심이 있습니다.",
    },
    semesters: [semesterKey],
    generatedAt: new Date().toISOString(),
  };
}

export const load: PageServerLoad = async (event) => {
  const devPreviewRole = resolveDevPreviewRole(event.url, event.cookies);
  let session = null;
  try {
    session = await event.locals.auth();
  } catch (error) {
    console.error("[Dashboard Load] Failed to resolve auth session:", error);
  }
  const term = currentTerm();
  const semester = { key: term, name: termLabel(term) };

  if (dev && devPreviewRole) {
    return {
      session,
      isAdmin: devPreviewRole === "admin",
      semester: semester.name,
      currentSemesterKey: semester.key,
      isMember: true,
      application: null,
      recentSeminars: [] as PublicRecentSeminar[],
      streamed: { dashboard: buildDevDashboardPreview(semester.key) },
    };
  }

  if (!session?.user?.email) {
    return {
      session: null,
      isAdmin: false,
      semester: semester.name,
      currentSemesterKey: semester.key,
      recentSeminars: await guestRecentSeminars(),
      streamed: { dashboard: null },
    };
  }

  const member = event.locals.member ?? null;

  const dashboardPromise = async (): Promise<
    DashboardData | { error: string } | null
  > => {
    if (!member) return null;

    try {
      const range = termRange(term);
      const [
        allMembers,
        directory,
        rawActivities,
        allRequests,
        privateInfo,
        allSeminars,
        rawEvents,
        allEvents,
        allStudies,
        activityIndex,
      ] = await Promise.all([
        getTable("members"),
        getDirectoryIndex(),
        getTable("activities"),
        getTable("seminar-requests"),
        getPrivateInfoOf(member.memberId),
        getTable("seminars"),
        getTable("events"),
        // 취소된 세미나는 회원 화면에서 사라진다 (services/visibility.ts).
        getMemberVisibleEvents(),
        getTable("studies"),
        // 회칙 지위·기록 수 — 공개 명단·관리자 화면·자동 승급과 같은 집계.
        // 위와 같은 표를 읽는다(같은 틱의 읽기는 한 번으로 묶인다) + 등록.
        memberActivityIndex({ publicOnly: false }),
      ]);
      // S9: 재가입 회원의 과거(legacy) 기록 연결 — 본인 행의 legacyMemberId
      const memberRow =
        allMembers.find((m) => m.id === member.memberId) ?? null;
      const legacyId = memberRow?.legacyMemberId ?? null;
      const myIds = new Set([member.memberId, ...(legacyId ? [legacyId] : [])]);

      const hiddenActivityIds = hiddenActivityIdsOf(allSeminars, rawEvents);
      const currentRaw: Activity[] = [];
      const attendedRaw: Activity[] = [];
      for (const a of rawActivities) {
        if (hiddenActivityIds.has(a.id)) continue;
        const d = new Date(a.date.start);
        if (d >= range.start && d < range.end) currentRaw.push(a);
        if (a.attendeeIds.some((id) => myIds.has(id))) attendedRaw.push(a);
      }
      const eventByActivityId = new Map(
        allEvents.map((e) => [e.activityId, e]),
      );
      const now = new Date();
      const mayParticipate = hasCapability(
        member.capabilities,
        CAPABILITIES.PARTICIPATE,
      );
      const record = memberRow ? activityIndex.of(memberRow) : null;

      // 취소는 세미나 행만 뒤집는다 — 신청 행은 "승인됨"인 채로 남는다. 발표자
      // 화면에는 "취소됨"으로 보여 준다(결정 2026-09-27, 예전의 "숨김"을 뒤집음).
      // 세미나가 취소 상태이거나, 그 세미나가 삭제되며 신청에 closedAs를 남긴 경우.
      const cancelledRequestIds = new Set(
        allSeminars
          .filter(
            (s) => s.publicationStatus === "cancelled" && s.sourceRequestId,
          )
          .map((s) => s.sourceRequestId),
      );
      const requests = allRequests
        .filter(
          (r) =>
            r.presenterIds.some((id) => myIds.has(id)) ||
            myIds.has(r.requesterId),
        )
        .map((r) => ({
          ...seminarRequestView(r),
          status:
            r.closedAs || cancelledRequestIds.has(r.id)
              ? ("cancelled" as const)
              : r.status,
        }));

      const currentActivities = currentRaw.map((a) => {
        const event = eventByActivityId.get(a.id);
        return ledgerRow(
          a,
          semester.key,
          event?.id ?? null,
          participationState(
            a,
            event,
            myIds,
            member.memberId,
            now,
            mayParticipate,
          ),
        );
      });

      const semesters = Array.from(
        new Set(attendedRaw.map((a) => termOfDateString(a.date.start))),
      );
      if (!semesters.includes(semester.key)) semesters.push(semester.key);
      semesters.sort((a, b) => compareSemesters(b, a));

      const pastAttended = attendedRaw
        .filter((a) => termOfDateString(a.date.start) !== semester.key)
        .map((a) =>
          ledgerRow(a, termOfDateString(a.date.start), null, {
            attended: true,
            isApplied: false,
            canApply: false,
            pendingAttendance: false,
          }),
        );

      return {
        activities: [...currentActivities, ...pastAttended],
        seminarRequests: requests,
        myStudies: allStudies
          .filter(
            (s) =>
              s.organizerIds.some((id) => myIds.has(id)) ||
              s.participantIds.some((id) => myIds.has(id)) ||
              s.pendingParticipantIds.some((id) => myIds.has(id)),
          )
          .map((s) => ({
            id: s.id,
            title: s.title,
            semester: s.semester,
            status: s.status,
            role: s.organizerIds.some((id) => myIds.has(id))
              ? "organizer"
              : s.participantIds.some((id) => myIds.has(id))
                ? "participant"
                : "pending",
          })),
        // STU-07: transfer proposals addressed to me — the acceptance entry point
        pendingTransfers: allStudies
          .filter((s) => s.pendingTransfer?.toMemberId === member.memberId)
          .map((s) => ({
            studyId: s.id,
            title: s.title,
            // STU invariant: exactly one organizer — transfers always come from them.
            fromMemberName: directory.get(s.organizerIds[0])?.name ?? "주최자",
            requestedAt: s.pendingTransfer?.requestedAt ?? "",
          })),
        myAttendanceStats: {
          total: currentActivities.length,
          attended: currentActivities.filter((a) => a.attended).length,
        },
        today: todayCheckIns({
          events: allEvents,
          activities: rawActivities,
          seminars: allSeminars,
          nameOf: (id) => directory.get(id)?.name,
          myIds,
          mayParticipate,
          now,
        }),
        standing: record
          ? {
              standing: record.standing,
              records: record.activity.records,
              threshold: REGULAR_RECORD_THRESHOLD,
            }
          : null,
        profile: {
          name: member.name,
          department: memberRow?.department ?? "",
          email: session?.user?.email ?? "",
          phone: formatPhoneForDisplay(privateInfo?.phone || ""),
          background: privateInfo?.background || "",
        },
        semesters,
        generatedAt: new Date().toISOString(),
      };
    } catch (e) {
      console.error("[Dashboard Load] Promise Error:", e);
      return { error: "데이터를 처리하는 중 오류가 발생했습니다." };
    }
  };

  return {
    session,
    isAdmin: member?.isAdmin ?? false,
    semester: semester.name,
    currentSemesterKey: semester.key,
    isMember: !!member,
    application: null,
    // 회원이 아닌 로그인 사용자도 게스트 첫 화면을 본다.
    recentSeminars: member ? [] : await guestRecentSeminars(),
    // Awaited, not streamed (W-21): an unsettled promise here makes the whole
    // response streamed, and Kit's streaming branch drops the status — which
    // silently turned every action failure on this page into a 200.
    streamed: { dashboard: await dashboardPromise() },
  };
};

export const actions = {
  /** EVT-02: apply to a not-yet-started seminar from the activity table. */
  applyActivity: async ({
    request,
    locals,
  }: {
    request: Request;
    locals: App.Locals;
  }) => {
    const data = await request.formData();
    return handleUserAction(locals, async () => {
      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");
      requireCapability(locals, CAPABILITIES.PARTICIPATE);
      // The id is checked before the ledger lookup — a bad one costs no read.
      const parsed = dashboardEventIdSchema.safeParse(
        formText(data, "eventId"),
      );
      if (!parsed.success) {
        return fail(400, {
          error: "VALIDATION_FAILED",
          issues: { eventId: parsed.error.issues[0].message },
        });
      }
      const eventId = parsed.data;
      await assertLedgerTarget(eventId);
      await applyToEvent(eventId, member.memberId);
      return {
        operation: "activityApplied" as const,
        activity: await ledgerRowFor(eventId, member.memberId),
      };
    });
  },

  cancelActivity: async ({
    request,
    locals,
  }: {
    request: Request;
    locals: App.Locals;
  }) => {
    const data = await request.formData();
    return handleUserAction(locals, async () => {
      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");
      requireCapability(locals, CAPABILITIES.PARTICIPATE);
      // The id is checked before the ledger lookup — a bad one costs no read.
      const parsed = dashboardEventIdSchema.safeParse(
        formText(data, "eventId"),
      );
      if (!parsed.success) {
        return fail(400, {
          error: "VALIDATION_FAILED",
          issues: { eventId: parsed.error.issues[0].message },
        });
      }
      const eventId = parsed.data;
      await assertLedgerTarget(eventId);
      await cancelEventApplication(eventId, member.memberId);
      return {
        operation: "activityCancelled" as const,
        activity: await ledgerRowFor(eventId, member.memberId),
      };
    });
  },

  /** STU-07: the transfer target accepts/declines from the dashboard. */
  acceptTransfer: async ({
    request,
    locals,
  }: {
    request: Request;
    locals: App.Locals;
  }) => {
    const studyId = formText(await request.formData(), "studyId");
    return handleUserAction(locals, async () => {
      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");
      // `/` is public-zone: the guard's POST capability gate never runs here.
      requireCapability(locals, CAPABILITIES.PARTICIPATE);
      await acceptTransfer(
        studyId,
        member.memberId,
        await requireActor(locals),
      );
      return {};
    });
  },

  declineTransfer: async ({
    request,
    locals,
  }: {
    request: Request;
    locals: App.Locals;
  }) => {
    const studyId = formText(await request.formData(), "studyId");
    return handleUserAction(locals, async () => {
      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");
      requireCapability(locals, CAPABILITIES.PARTICIPATE);
      await declineTransfer(
        studyId,
        member.memberId,
        await requireActor(locals),
      );
      return {};
    });
  },

  updateProfile: async ({
    request,
    locals,
    url,
    cookies,
  }: {
    request: Request;
    locals: App.Locals;
    url: URL;
    cookies: import("@sveltejs/kit").Cookies;
  }) => {
    const devPreviewRole = resolveDevPreviewRole(url, cookies);
    if (dev && devPreviewRole) return { success: true, preview: true };

    const data = await request.formData();
    // formText, not a cast: a File in `phone` reached .replace() here, before
    // the wrapper, and answered 500 (audit LC09-3).
    const parsed = dashboardProfileInputSchema.safeParse({
      phone: formText(data, "phone"),
      background: formText(data, "background"),
    });

    return handleUserAction(locals, async () => {
      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");
      requireCapability(locals, CAPABILITIES.MANAGE_SELF);
      if (!parsed.success) {
        return fail(400, {
          error: "VALIDATION_FAILED",
          issues: dashboardProfileIssues(parsed.error),
        });
      }
      const profile = parsed.data;
      // MEM-04: own row only — resolved from the session, never from the form.
      await updateOwnProfile(member.memberId, profile);
      return { operation: "profileUpdated" as const, profile };
    });
  },
};
