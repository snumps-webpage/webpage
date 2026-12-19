import { z } from "zod";
import { MemberSchema } from "./member";
import { PrivateInfoSchema } from "./private-info";
import { ActivitySchema } from "./activity";
import { EventSchema } from "./event";
import { ApplicationSchema } from "./application";
import { SeminarRequestSchema } from "./seminar-request";
import { StudyRequestSchema } from "./study-request";
import { StudySchema } from "./study";
import { SeminarSchema } from "./seminar";
import { SeminarSeriesSchema } from "./seminar-series";
import { GalleryDinnerSchema } from "./gallery-dinner";
import { RegistrationSchema } from "./registration";
import { MailTemplateSchema } from "./mail-template";
import { MailRuleSchema } from "./mail-rule";
import { MailVariableSchema } from "./mail-variable";
import { MailRuleHistorySchema } from "./mail-rule-history";
import { MailBroadcastSchema } from "./mail-broadcast";
import { MailBroadcastDraftSchema } from "./mail-broadcast-draft";
import { RoleTitleSchema } from "./role-title";
import { ExecutiveProfileSchema } from "./executive-profile";
import { SpeakerSchema } from "./speaker";
import {
  CharterAmendmentSchema,
  CharterDocumentSchema,
  CharterEditionSchema,
} from "./charter";

/**
 * The table registry — which documents app_tables holds and what shape each
 * has (API-SPEC §2). The attendance queue is not here: it is stored per event
 * in app_queues (see ./attendance-record).
 */
export const TABLES = {
  members: MemberSchema,
  "private-info": PrivateInfoSchema,
  // S9: 학기별 등록제 — 등록 행 (승인이 생성)
  registrations: RegistrationSchema,
  // S9: 노션 이주분 원본 — 순수 기록용 아카이브. 운영 로직은 절대 쓰지(write) 않는다.
  "legacy-members": MemberSchema,
  "legacy-private-info": PrivateInfoSchema,
  activities: ActivitySchema,
  events: EventSchema,
  applications: ApplicationSchema,
  "seminar-requests": SeminarRequestSchema,
  "study-requests": StudyRequestSchema,
  studies: StudySchema,
  seminars: SeminarSchema,
  "seminar-series": SeminarSeriesSchema,
  // 외부 연사 명단 (승인 때 등록, 관리자 수정) — 연락처가 있어 공개 load 금지
  speakers: SpeakerSchema,
  "gallery-dinner": GalleryDinnerSchema,
  // 자동 메일 템플릿 오버라이드 — 관리자 대시보드에서 편집 (기본값은 코드)
  "mail-templates": MailTemplateSchema,
  // S10: 이벤트→템플릿→수신자 발송 규칙 (이벤트·수신자 종류는 코드의 닫힌 집합)
  "mail-rules": MailRuleSchema,
  // S10 확장: 전 템플릿 공용 {{변수}} — 코드 기본값 오버라이드 + 관리자 정의
  "mail-variables": MailVariableSchema,
  // 이벤트별 규칙의 직전 스냅숏 (되돌리기 1단계)
  "mail-rule-history": MailRuleHistorySchema,
  // 전체 회원 .eml 발송 기록 (중복 발송 차단·감사, 수신자 주소는 저장하지 않음)
  "mail-broadcasts": MailBroadcastSchema,
  // .eml 업로드 한 건마다 하나인 편집 초안 (본문 HTML은 staging의 draft.html)
  "mail-broadcast-drafts": MailBroadcastDraftSchema,
  // 임원 직위 옵션 (커스텀 추가분 — 기본 직위는 코드)
  "role-titles": RoleTitleSchema,
  // 역대 회장단 공개 프로필 (본인·관리자가 필드별 공개 방식을 고른다)
  "executive-profiles": ExecutiveProfileSchema,
  // 회칙·세칙 (docs/specs/2026-12-19-charter-db-design.md). 판은 불변 —
  // 공포 흐름(flow_promulgate_charter_amendment)과 이관 시드만 쓴다(이관 기록의
  // 빈 날짜 칸은 flow_fill_charter_record가 채운다).
  "charter-documents": CharterDocumentSchema,
  "charter-editions": CharterEditionSchema,
  "charter-amendments": CharterAmendmentSchema,
} as const;

export type TableName = keyof typeof TABLES;
export type RowOf<N extends TableName> = z.infer<(typeof TABLES)[N]>;

export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

/** Every stored object is wrapped so field-shape changes can branch on version. */
export const envelope = <S extends z.ZodTypeAny>(row: S) =>
  z.object({ schemaVersion: z.literal(1), rows: z.array(row) });

export const SCHEMA_VERSION = 1;

export * from "./common";
export * from "./member";
export * from "./private-info";
export * from "./activity";
export * from "./event";
export * from "./attendance-record";
export * from "./application";
export * from "./seminar-request";
export * from "./study-request";
export * from "./study";
export * from "./seminar";
export * from "./seminar-series";
export * from "./gallery-dinner";
export * from "./registration";
export * from "./mail-template";
export * from "./mail-rule";
export * from "./mail-variable";
export * from "./mail-rule-history";
export * from "./mail-broadcast";
export * from "./mail-broadcast-draft";
export * from "./role-title";
export * from "./executive-profile";
export * from "./speaker";
export * from "./charter";
