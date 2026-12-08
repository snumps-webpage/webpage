import { z } from "zod/v4";
import { RECORD_ACTIVITY_TYPES } from "$lib/constants";
import { localDateTimeMs, localDateTimeSchema } from "$lib/domain/form-data";
import type { PublicFileReference } from "$lib/domain/public-content";
import type { StudyStatus } from "$lib/domain/studies";
import {
  SEMINAR_DURATION_MINUTES,
  SEMINAR_KINDS,
  type SeminarKind,
} from "$lib/domain/seminars";
import type { ExternalSpeaker } from "$lib/domain/speakers";

export interface AdminContentFile extends Omit<PublicFileReference, "url"> {
  url: string | null;
  contentType: string;
  /** null when not known (files listed from stored keys) */
  size: number | null;
}

export interface AdminSeminarRecord {
  id: string;
  sourceRequestId: string | null;
  /** null: not known (migrated rows, requests from before the form asked) */
  kind: SeminarKind | null;
  title: string;
  term: string;
  description: string;
  prerequisites: string;
  /** null: not recorded (the request's duration is free text) */
  durationMinutes: number | null;
  /** 신청자 선호 세미나 시점 (빈 문자열이면 미선택) */
  preferredTiming: string;
  /** 외부 영상 링크 — 제목은 비어 있을 수 있다 */
  videos: { url: string; title: string }[];
  /** 회원 발표자 — 옛 회원·탈퇴 회원의 기록된 id도 그대로 (지우기 전까지 보존) */
  presenters: { id: string; name: string; detail: string; email: string }[];
  externals: ExternalSpeaker[];
  /** domain/speakers.ts speakerLine */
  speakerLine: string;
  scheduledAt: string | null;
  endsAt: string | null;
  location: string | null;
  activityId: string | null;
  eventId: string | null;
  files: AdminContentFile[];
}

export interface AdminStudyTransferHistoryEntry {
  fromMemberId: string;
  toMemberId: string;
  changedAt: string;
  byAdmin: boolean;
}

export interface AdminStudyRecord {
  id: string;
  sourceRequestId: string | null;
  title: string;
  term: string;
  status: StudyStatus;
  description: string;
  material: string;
  organizerIds: string[];
  organizerNames: string[];
  participantIds: string[];
  /** participantIds named through the merged directory, in the same order */
  participantPeople: { id: string; name: string; department: string }[];
  /** attendees of the activities linked to this study — '출석자에서 채우기' */
  attendeeCandidates: string[];
  pendingTransfer: { toMemberId: string; requestedAt: string } | null;
  transferHistory: AdminStudyTransferHistoryEntry[];
  sessionCount: number;
  /** activities whose studyId is this study — deleteStudy refuses those too */
  linkedActivityCount: number;
  files: AdminContentFile[];
}

/*
 * Input rules for the record editors' ?/create and ?/update actions, keyed by
 * the field names the editors render issues under; the actions check nothing
 * by hand. Free text is bounded. Text that migrated rows often lack
 * (descriptions, materials) is not required, so an old record can still be
 * edited without inventing content for it.
 */

const termSchema = z
  .string()
  .trim()
  .regex(/^\d{2}-(?:[12SW])$/, "학기는 YY-1·YY-2·YY-S·YY-W 형식이어야 합니다.");

/** A picked record id (activity, member); "" when nothing is picked. */
const pickedIdSchema = z.string().trim().max(200, "선택 값을 확인해 주세요.");

const optionalLocalDateTime = z.union([z.literal(""), localDateTimeSchema]);

const activityRecordFields = {
  title: z.string().trim().min(1, "활동명을 입력해 주세요.").max(160),
  type: z.enum(RECORD_ACTIVITY_TYPES, {
    message: "활동 유형을 선택해 주세요.",
  }),
  start: localDateTimeSchema,
  end: optionalLocalDateTime,
};

/**
 * The date pair's own rules (audit LC03-1): an end needs a start — update
 * drops the whole date when `start` is empty — and comes after it, compared
 * as instants. A session connected to the activity copies this range.
 */
function checkActivityDates(
  value: { start: string; end: string },
  context: z.RefinementCtx,
) {
  if (value.end && !value.start) {
    context.addIssue({
      code: "custom",
      path: ["start"],
      message: "종료 시간을 바꾸려면 시작 시간도 입력해 주세요.",
    });
  } else if (localDateTimeMs(value.end) <= localDateTimeMs(value.start)) {
    context.addIssue({
      code: "custom",
      path: ["end"],
      message: "종료 시간은 시작 시간보다 뒤여야 합니다.",
    });
  }
}

/** Fields: title, type, start / end (KST `datetime-local`, end optional). */
export const adminActivityRecordSchema = z
  .object(activityRecordFields)
  .superRefine(checkActivityDates);

/**
 * Update leaves the date alone when the editor sends no `start`, and the type
 * alone when it sends none — the type select of a study-linked activity is
 * disabled, and a disabled select is not submitted (snumps-webpage/D-000107).
 */
export const adminActivityRecordUpdateSchema = z
  .object({
    ...activityRecordFields,
    type: z.union([z.literal(""), activityRecordFields.type]),
    start: optionalLocalDateTime,
  })
  .superRefine(checkActivityDates);

/** The dinner gallery: a year label ("2026", or "미상" from the migration). */
export const adminGalleryRecordSchema = z.object({
  year: z.string().trim().min(1, "연도를 입력해 주세요.").max(20),
  activityId: pickedIdSchema,
});

const { min: MIN_MINUTES, max: MAX_MINUTES } = SEMINAR_DURATION_MINUTES;

/**
 * Fields: title, term (posted as `semester`), description, kind,
 * durationMinutes, prerequisites. Speakers are validated separately
 * (domain/speakers.ts). An empty kind or duration means "unknown" and parses
 * to null — what migrated and approved seminars hold (#7, #12). Duration is
 * whole minutes within the stored range.
 */
export const adminSeminarRecordSchema = z.object({
  title: z.string().trim().min(1, "세미나 제목을 입력해 주세요.").max(160),
  term: termSchema,
  description: z
    .string()
    .trim()
    .max(2400, "세미나 설명은 2400자 이하로 입력해 주세요."),
  kind: z
    .string()
    .refine(
      (v) => v === "" || (SEMINAR_KINDS as readonly string[]).includes(v),
      "정기 또는 비정기를 선택해 주세요.",
    )
    .transform((v) => (v === "" ? null : (v as SeminarKind))),
  durationMinutes: z
    .string()
    .trim()
    .refine(
      (v) =>
        v === "" || (/^\d+$/.test(v) && +v >= MIN_MINUTES && +v <= MAX_MINUTES),
      `소요 시간은 ${MIN_MINUTES}~${MAX_MINUTES}분 사이의 분 단위 정수로 입력해 주세요.`,
    )
    .transform((v) => (v === "" ? null : Number(v))),
  // the request form's bound — approval copies a request's text here
  prerequisites: z
    .string()
    .trim()
    .max(2_000, "선수지식은 2,000자 이하로 입력해 주세요."),
});

/** Fields: title, term (`semester`), description, material (`textbook`). */
export const adminStudyRecordSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "스터디 제목을 2자 이상 입력해 주세요.")
    .max(160),
  term: termSchema,
  description: z
    .string()
    .trim()
    .max(2400, "스터디 설명은 2400자 이하로 입력해 주세요."),
  material: z
    .string()
    .trim()
    .max(500, "교재 또는 자료는 500자 이하로 입력해 주세요."),
  note: z.string().trim().max(2400, "메모는 2400자 이하로 입력해 주세요."),
});

/** Create also picks the organizer (update changes it via ?/setOrganizer). */
export const adminStudyRecordCreateSchema = adminStudyRecordSchema.extend({
  organizerId: pickedIdSchema.min(1, "주최자를 선택해 주세요."),
});
