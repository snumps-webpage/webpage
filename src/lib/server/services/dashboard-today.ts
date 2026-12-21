import { toKstIso } from "$lib/server/core/time";
import { effectiveStatus } from "$lib/server/services/events";
import { speakerDisplay, speakerLine } from "$lib/domain/speakers";
import type { Activity, Event, Seminar } from "$lib/server/data/schemas";
import type { DashboardTodayItem } from "$lib/domain/dashboard";

/** "YYYY-MM-DD" of an instant, in KST. */
function kstDay(instant: string | Date): string {
  return toKstIso(new Date(instant)).slice(0, 10);
}

/**
 * 대시보드의 "오늘" — 오늘(KST) 시작하는, 지금 체크인할 수 있는 출석 이벤트.
 *
 * 체크인 규칙은 기존 것을 그대로 쓴다: 회원 면의 이벤트(`events`는
 * `getMemberVisibleEvents()`의 결과여야 한다 — 취소·숨김 제외), 체크인 서비스와
 * 같은 열림 판정(`effectiveStatus === "active"`), PARTICIPATE 권한
 * (`/(member)/events/[id]/[type]`의 가드, `mayParticipate`). 이미 출석 명단에
 * 오른 활동은 뺀다. 체크인 주소(`/events/<pathId>/<attendCode>`)는 싣지 않는다 —
 * 발표자가 현장에서만 나눠 주는 숨긴 링크(PRES-04)라서, 대시보드에 띄우면 현장에
 * 없는 회원도 체크인할 수 있게 된다(2026-12-21 사용자 결정: 안내만).
 *
 * 표를 새로 읽지 않는다 — 대시보드 로드가 이미 읽은 행을 받는다.
 */
export function todayCheckIns(input: {
  events: readonly Event[];
  activities: readonly Activity[];
  seminars: readonly Seminar[];
  nameOf: (id: string) => string | undefined;
  myIds: ReadonlySet<string>;
  mayParticipate: boolean;
  now: Date;
}): DashboardTodayItem[] {
  if (!input.mayParticipate) return [];
  const today = kstDay(input.now);
  const activityById = new Map(input.activities.map((a) => [a.id, a]));
  const seminarByActivity = new Map(
    input.seminars.flatMap((s) => (s.activityId ? [[s.activityId, s]] : [])),
  );
  return input.events
    .filter(
      (e) =>
        kstDay(e.date.start) === today &&
        effectiveStatus(e, input.now) === "active" &&
        !activityById
          .get(e.activityId)
          ?.attendeeIds.some((id) => input.myIds.has(id)),
    )
    .sort((a, b) => a.date.start.localeCompare(b.date.start))
    .map((e) => {
      const seminar = seminarByActivity.get(e.activityId);
      return {
        eventId: e.id,
        title: e.title,
        type: e.type,
        startsAt: e.date.start,
        kind: seminar?.kind ?? null,
        location: seminar?.schedule?.location ?? null,
        sessionNo: e.sessionNo,
        // 체크인 페이지와 같은 규칙: 세미나 행이 있으면 그 연사, 없으면 이벤트의 발표자.
        speakerLine: speakerLine(
          speakerDisplay(
            seminar ?? { presenterIds: e.presenterIds, externalSpeakers: [] },
            input.nameOf,
          ),
        ),
      };
    });
}
