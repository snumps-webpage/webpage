import { chunk, siteOrigin } from "$lib/server/core/http";
import { KST_OFFSET_MS } from "$lib/server/core/time";
import { emitMailEvent } from "./dispatch";
import { externalLabel, type ExternalSpeaker } from "$lib/domain/speakers";

/**
 * S10 어댑터: 전 회원 공지·회장단 통지도 이벤트 emit으로 위임한다.
 * 수신자 결정(옵트인 필터·Bcc 배치·회장단 해석)은 dispatch.ts의 해석기가
 * 담당한다. 반환 계약(boolean)은 그대로 — 승인 흐름은 메일에 의존하지 않는다.
 */

export { chunk };

export interface AnnouncedSchedule {
  startsAt: string;
  /** "HH:mm" (KST). `null`이면 **시각을 모른다** — 메일도 날짜만 적는다. */
  startTime?: string | null;
  endsAt: string | null;
  location: string;
}

/**
 * 메일 본문의 일시 표기. 회원이 캘린더를 열지 않고도 읽을 수 있어야 하므로
 * ISO가 아니라 한국어 표기로, 언제나 KST로 찍는다 — 서버 시간대와 무관하게.
 */
export function formatAnnouncedSchedule(schedule: AnnouncedSchedule): string {
  // 시각을 모르면 **날짜만**. 관리자 화면의 `시각 미정`이 그 뜻이고, 화면은 이미
  // 날짜만 보여 준다. 여기서 자정을 시각처럼 적으면 아무도 적지 않은 사실이
  // 수백 명에게 나간다.
  const timeKnown =
    schedule.startTime !== null && schedule.startTime !== undefined;
  const date = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(new Date(schedule.startsAt));
  if (!timeKnown) return date;
  const start = `${date} ${kstClockKo(schedule.startsAt)}`;
  return schedule.endsAt ? `${start} – ${kstClockKo(schedule.endsAt)}` : start;
}

/**
 * "오후 07:00" — 시각을 KST로 직접 적는다. Intl의 오전/오후(dayPeriod)는 실행 환경의 ICU 데이터에
 * 따라 달라서 Node 22는 "PM 07:00"을 냈다(CI 실패). 날짜 부분은 두 환경 모두 한국어로 나온다.
 */
export function kstClockKo(iso: string): string {
  const kst = new Date(new Date(iso).getTime() + KST_OFFSET_MS);
  const hours = kst.getUTCHours();
  const minutes = kst.getUTCMinutes();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${hours < 12 ? "오전" : "오후"} ${pad(hours % 12 || 12)}:${pad(minutes)}`;
}

/** 일정이 없는(이주로 잃은) 행도 공지는 나가야 한다 — 자리만 비운다. */
function scheduleVars(schedule: AnnouncedSchedule | null) {
  return schedule
    ? {
        schedule: formatAnnouncedSchedule(schedule),
        location: schedule.location,
      }
    : { schedule: "추후 공지", location: "추후 공지" };
}

/** 제목용 짧은 날짜 "12월 3일(수)" (KST). */
function shortDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("month")} ${part("day")}일(${part("weekday")})`;
}

/** 공지가 읽는 세미나 필드 (schemas/seminar.ts의 부분집합). */
export interface AnnouncedSeminar {
  id: string;
  title: string;
  description: string;
  prerequisites: string;
  durationMinutes: number | null;
  presenterIds: readonly string[];
  presenterEmails: Readonly<Record<string, string>>;
  externalSpeakers: readonly ExternalSpeaker[];
  schedule: AnnouncedSchedule | null;
}

type NameOf = (id: string) => string | undefined;

/**
 * 연사 줄: 한 사람에 한 줄, "연사: " 뒤에 들여 맞춘다. 연락 이메일은 연사가
 * 적은 경우에만 붙는다(D-000283) — 이 메일은 수신 동의한 전 회원에게 간다.
 */
function speakerLines(seminar: AnnouncedSeminar, nameOf: NameOf): string {
  const lines = [
    ...seminar.presenterIds.map((id) => ({
      label: nameOf(id) ?? "알 수 없음",
      email: seminar.presenterEmails[id] ?? "",
    })),
    ...seminar.externalSpeakers.map((s) => ({
      label: externalLabel(s),
      email: s.email,
    })),
  ].map(({ label, email }) => (email ? `${label} · ${email}` : label));
  return lines.length ? lines.join("\n      ") : "추후 공지";
}

/** 템플릿 공통 변수. 비어 있는 선택 칸은 앞 줄바꿈까지 통째로 빠진다. */
function seminarVars(seminar: AnnouncedSeminar, nameOf: NameOf) {
  const details = [
    seminar.durationMinutes !== null
      ? `소요: ${seminar.durationMinutes}분`
      : "",
    seminar.prerequisites ? `선수지식: ${seminar.prerequisites}` : "",
  ].filter(Boolean);
  const bios = seminar.externalSpeakers.filter((s) => s.bio);
  return {
    title: seminar.title,
    speakers: speakerLines(seminar, nameOf),
    details: details.map((line) => `\n${line}`).join(""),
    speakerBios: bios.length
      ? `\n\n[초청 연사 소개]\n${bios.map((s) => `${s.name} — ${s.bio}`).join("\n")}`
      : "",
    seminarUrl: `${siteOrigin()}/archive/seminars/${encodeURIComponent(seminar.id)}`,
    siteUrl: siteOrigin(),
    optOutUrl: `${siteOrigin()}/settings/notifications`,
  };
}

/**
 * 전 회원 공개 공지 (Bcc 배치, 실패는 기록만 하고 던지지 않는다). `sentAny`는
 * 아무에게도 가지 않은 실패(재시도 안전)와 일부 묶음만 간 실패(재시도하면
 * 중복)를 가른다.
 */
export async function sendSeminarAnnouncement(
  seminar: AnnouncedSeminar,
  nameOf: NameOf,
): Promise<{ ok: boolean; sentAny: boolean }> {
  const tally = { sent: 0, failed: 0 };
  const ok = await emitMailEvent(
    "seminar.published",
    {
      ...seminarVars(seminar, nameOf),
      description: seminar.description,
      date: seminar.schedule
        ? shortDate(seminar.schedule.startsAt)
        : "일정 미정",
      ...scheduleVars(seminar.schedule),
    },
    { tally },
  );
  return { ok, sentAny: tally.sent > 0 };
}

/** 공개된 세미나의 일정이 바뀌면 같은 수신자에게 이전→변경을 알린다. */
export async function sendSeminarScheduleChange(
  seminar: AnnouncedSeminar & { schedule: AnnouncedSchedule },
  previous: AnnouncedSchedule | null,
  nameOf: NameOf,
): Promise<boolean> {
  const before = scheduleVars(previous);
  return emitMailEvent("seminar.schedule-changed", {
    ...seminarVars(seminar, nameOf),
    ...scheduleVars(seminar.schedule),
    previousSchedule: before.schedule,
    previousLocation: before.location,
  });
}

/**
 * 취소 공지 — **사실만** 싣는다. 사유를 담을 변수를 만들지 않는 것이 결정이다:
 * 자리를 만들면 그 자리가 채워지고, 발표자의 사정이 전 회원에게 나간다.
 */
export async function sendSeminarCancellation(
  seminar: AnnouncedSeminar,
  nameOf: NameOf,
): Promise<boolean> {
  return emitMailEvent("seminar.cancelled", {
    ...seminarVars(seminar, nameOf),
    ...scheduleVars(seminar.schedule),
  });
}

/**
 * MEM-07: notify the current-term president/vice-president of a withdrawal
 * request. Falls back to the admin list when no executive email resolves.
 */
export async function notifyExecutivesOfWithdrawal(
  memberName: string,
): Promise<boolean> {
  return emitMailEvent("withdrawal.requested", {
    memberName,
    adminUrl: `${siteOrigin()}/admin/members`,
  });
}

/** 공포 공지가 읽는 개정안 필드 (schemas/charter.ts의 부분집합). */
export interface PromulgatedAmendment {
  id: string;
  title: string;
  reason: string | null;
  /** "YYYY-MM-DD" */
  promulgatedAt: string;
  effectiveAt: string;
}

/** "2026년 12월 19일" — 날짜만 있는 값을 그대로 읽는다(시간대 변환 없음). */
function koreanDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/**
 * 회칙 개정 공포 공지 (charter.promulgated). 공포가 커밋된 뒤 회장이 메일을
 * 골랐을 때만 부른다. 실패는 기록만 하고 던지지 않는다 — 공포는 되돌리지 않는다.
 */
export async function sendCharterPromulgation(
  amendment: PromulgatedAmendment,
): Promise<{ ok: boolean; sentAny: boolean }> {
  const tally = { sent: 0, failed: 0 };
  const ok = await emitMailEvent(
    "charter.promulgated",
    {
      title: amendment.title,
      promulgatedAt: koreanDate(amendment.promulgatedAt),
      effectiveAt: koreanDate(amendment.effectiveAt),
      reason: amendment.reason ?? "(개정 이유는 공포문을 참고해 주세요.)",
      amendmentUrl: `${siteOrigin()}/about/charter/amendments/${encodeURIComponent(amendment.id)}`,
      optOutUrl: `${siteOrigin()}/settings/notifications`,
    },
    { tally },
  );
  return { ok, sentAny: tally.sent > 0 };
}
