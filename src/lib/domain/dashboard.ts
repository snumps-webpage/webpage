import { z } from "zod/v4";
import { fieldIssues } from "$lib/domain/form-data";
import { backgroundInput, phoneInput } from "$lib/domain/members";
import type { ActivityType } from "$lib/constants";
import type { SeminarKind } from "$lib/domain/seminars";
import type { MemberStanding } from "$lib/domain/member-activity";

export type DashboardActivityState =
  "available" | "applied" | "pending" | "attended" | "absent" | "scheduled";

export interface DashboardActivityItem {
  id: string;
  title: string;
  type: ActivityType;
  startsAt: string;
  semester: string;
  detailUrl: string | null;
  eventId: string | null;
  isApplied: boolean;
  canApply: boolean;
  pendingAttendance: boolean;
  attended: boolean;
}

/**
 * 대시보드 "오늘" 카드의 한 줄 — 오늘(KST) 체크인할 수 있는 출석 이벤트
 * (server/services/dashboard-today.ts). `checkInPath`는 기존 체크인 페이지 주소다.
 */
export interface DashboardTodayItem {
  eventId: string;
  title: string;
  type: ActivityType;
  startsAt: string;
  kind: SeminarKind | null;
  location: string | null;
  sessionNo: number | null;
  speakerLine: string;
  checkInPath: string;
}

/**
 * 대시보드 방주의 회칙 지위 — 공개 명단·관리자 화면과 같은 집계
 * (server/public/member-activity.ts `memberActivityIndex`). `records`는 회칙 활동
 * 기록 수, `threshold`는 정회원 요건(REGULAR_RECORD_THRESHOLD).
 */
export interface DashboardStanding {
  standing: MemberStanding;
  records: number;
  threshold: number;
}

export interface DashboardProfile {
  name: string;
  department: string;
  email: string;
  phone: string;
  background: string;
}

export type DashboardRequestStatus =
  "pending" | "approved" | "rejected" | "withdrawn" | "cancelled";

export interface DashboardRequestItem {
  id: string;
  type: "seminar" | "study";
  title: string;
  status: DashboardRequestStatus;
  submittedAt: string;
  actionPath: string | null;
}

export type DashboardOperationResult =
  | {
      success: true;
      operation: "profileUpdated";
      profile: Pick<DashboardProfile, "phone" | "background">;
    }
  | {
      success: true;
      operation: "activityApplied" | "activityCancelled";
      activity: DashboardActivityItem;
    };

export const dashboardEventIdSchema = z
  .string()
  .trim()
  .min(1, "활동을 선택해 주세요.")
  .max(200, "활동 id를 확인해 주세요.");

/** The member's own edit of the two private-info fields (audit LC11-4). */
export const dashboardProfileInputSchema = z.object({
  phone: phoneInput,
  background: backgroundInput,
});

export function dashboardActivityState(
  activity: DashboardActivityItem,
): DashboardActivityState {
  if (activity.attended) return "attended";
  if (activity.pendingAttendance) return "pending";
  if (activity.isApplied) return "applied";
  if (activity.canApply) return "available";
  if (new Date(activity.startsAt).getTime() < Date.now()) return "absent";
  return "scheduled";
}

/**
 * What the ledger says when apply/cancel is refused. A cancelled event is 404
 * on purpose — for members it no longer exists (services/visibility.ts).
 */
export function dashboardActivityErrorMessage(code: string | undefined) {
  switch (code) {
    case "EVENT_NOT_OPEN":
      return "신청 가능한 시간이 지났습니다.";
    case "NOT_FOUND":
      return "더 이상 신청할 수 없는 활동입니다. 새로고침해 주세요.";
    case "FORBIDDEN":
      return "이번 학기 등록 회원만 참여할 수 있습니다.";
    default:
      return "참여 상태를 변경하지 못했습니다.";
  }
}

export function dashboardProfileIssues(error: z.ZodError) {
  return fieldIssues(error, ["phone", "background"] as const);
}
