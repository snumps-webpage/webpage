# Database Schema Reference

> 권위 있는 정의는 zod 스키마다 — `src/lib/server/data/schemas/*.ts`, 레지스트리는 `schemas/index.ts`의 `TABLES`.
> 이 문서는 그 요약이며, 필드가 바뀌면 함께 갱신한다. 관계는 전부 id 참조(외래키 없음)다.

## 저장 형식

| Postgres 테이블 | 키                      | 내용                                                            |
| --------------- | ----------------------- | --------------------------------------------------------------- |
| `app_tables`    | `name` (앱 테이블 이름) | `doc = {schemaVersion: 1, rows: [...]}`, `version` (CAS용)      |
| `app_queues`    | `event_id`              | 이벤트 하나의 출석 큐 문서                                      |
| `audit_log`     | `id`                    | `at, actor, action, target_tb, target_id, detail` — INSERT 전용 |

마이그레이션 (`supabase/migrations/`, 운영과 메모리 백엔드(PGlite)가 같은 파일을 적용한다):

| 파일                                            | 내용                                                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `20260901000000_documents.sql`                  | 테이블 3종, RLS deny-all, 버킷 3개                                                             |
| `20260928000000_atomic_flows.sql`               | 여러 문서를 한 트랜잭션에서 바꾸는 `flow_*` 함수와 헬퍼 ([ATOMIC-FLOWS](spec/ATOMIC-FLOWS.md)) |
| `20260928000100_seminar_publication_status.sql` | `publicationStatus`가 없는 세미나 행에 `"published"`를 명시 (코드 배포 전에 적용)              |
| `20260928000200_assets_bucket_private.sql`      | `assets` 버킷을 비공개로 (C-22)                                                                |
| `20260928000300_seminar_fields.sql`             | 세미나 행에 `kind`·`durationMinutes`·`prerequisites`·`announce`를 명시 (코드 배포 전에 적용)   |
| `20260928000400_member_revocation_reason.sql`   | 회원 행에 `alumniRevocationReason: null`을 명시 (코드 배포 전에 적용)                          |

SQL 흐름이 쓴 행은 zod 쓰기 게이트를 거치지 않는다. 그래서 흐름은 기본값까지 명시해 행을 만들고, 흐름
테스트는 `expectTablesValid()`로 저장된 문서를 엄격하게 다시 디코드한다(모르는 키·기본값에 기댄 행 거부).

## 공용 타입 (`schemas/common.ts`)

- `DateTime` — 오프셋 포함 ISO 8601, KST(`+09:00`)로 저장. `DateOnly` — `YYYY-MM-DD`.
- `Term` — 학기 `YY-1`(3–8월) / `YY-2`(9–2월). 파생 학기와 직위 학기는 이것만 쓴다.
- `Semester` — 기록용 학기, 방학 `YY-S`/`YY-W`까지 허용 (세미나·스터디).
- `ActivityType` — `세미나 | 스터디 | 회의 | 회식 | 특위 활동 | 임원진 사업 | 기타` (`특위 활동`·`임원진 사업`은 snumps-webpage/D-000139·140).
- `SourceRequestId` — 멱등 앵커 (신청 id 또는 `<studyId>:<date>`), 없으면 `null`. 흐름 함수가 같은 락 아래서
  이 앵커로 이미 만든 기록을 찾아 재사용한다 — 반복 클릭·재시도가 기록을 두 번 만들지 않는다.

## 회원

### `members` 🔒 일부

| 필드                                   | 설명                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `id`, `name`, `department`, `joinedAt` | 기본 정보. `joinedAt`은 새 행에 필수(승인 흐름이 채우고 날짜가 아니면 거부) — `null`은 규칙 전 행의 디코드용 |
| `status`                               | `associate`(준회원) · `regular`(정회원) · `withdrawn`, `statusChangedAt`                                     |
| `withdrawal`                           | 탈퇴 유예 `{requestedAt, previousStatus, holdBy, holdAt}` 또는 `null`                                        |
| `isAlumni`, `alumniRevoked`            | 동문 지위. 취소 플래그는 끈적하다 — 재승격해도 동문이 되살아나지 않는다                                      |
| `alumniRevocationReason`               | 유고 박탈 사유 또는 `null`. 회원 행과 함께 지워진다 — 감사 로그에는 `{hasReason: true}`만(결정 #18)          |
| `roles[]`                              | `{term, title}` — 학기별 임원 직위                                                                           |
| `isAdmin`                              | 관리자 권한의 유일한 원천 (D4)                                                                               |
| `publicContact`                        | **폐기** (결정 #19) — 아무도 쓰거나 읽지 않는다. 기존 문서·백업 디코드용으로만 남은 필드                     |
| `project`                              | `{title, url?}` 또는 `null`                                                                                  |
| `legacyMemberId`                       | 재가입 시 매칭된 `legacy-members` 행                                                                         |

### `private-info` 🔒 PII — 공개 로드에 나가지 않는다 (예외: 현 회장·부회장의 `phone`, `hidePublicPhone` 옵트아웃)

`memberId`(→ members, 단방향), `email`(로그인 키, 옛 회원은 빈 문자열), `phone`, `background`,
`studentId`, `mailPrefs.announcements`, `hidePublicPhone`.

### `registrations` (S9)

`memberId`, `term`, `registeredAt` — 가입/재가입 승인이 만든다. 이번 학기 행이 있어야 참여 권한이 생긴다.

### `legacy-members`, `legacy-private-info`

Notion 이주분 원본 — 스키마는 `members`/`private-info`와 같고 **앱은 쓰지 않는다**. 표시용 디렉터리만 읽는다.

### `applications` 🔒

미처리 가입 신청만 (`name, email, phone, department, studentId, background, createdAt`). 상태 필드 없음 —
승인·거절·철회 모두 행을 지운다.

## 활동과 출석

### `activities`

`title`, `date{start, end}`, `type`, `attendeeIds[]` — 출석 기록의 원천.

### `events`

출석 세션. `status`: `draft | active | expired | cancelled`(최종). `pathId`·`attendCode`(출석 링크),
`activityId`(필수), `applicantIds[]`, `presenterIds[]`, `studyId`, `sessionNo`, `autoGenerated`
(일정 기반 자동 생성이 없어진 뒤로 새 행은 항상 `false`).

### 출석 큐 (`app_queues`, 레지스트리 밖)

`memberId, eventId, startTime, endTime, status(pending|approved|rejected)`.

## 세미나

### `seminar-requests`

`title, description, prerequisites, duration, preferredTiming, presenterIds[], attachment, posterKey,
kind, requesterId, status(pending|approved|rejected|withdrawn), closedAs, createdAt`.

- `kind` — `regular`(정기) | `irregular`(비정기). 폼은 항상 묻는다. 저장하기 전의 옛 행은 `null`.
- `closedAs` — 이 신청으로 만든 세미나가 `cancelled`(취소) 또는 `deleted`(삭제)됐다는 표시, 아니면 `null`.
  `status`는 심사 결과(`approved`)를 그대로 두고, 행은 이력으로 남아 발표자 대시보드에 "취소됨"으로 보인다
  (결정 2026-09-27). 세미나 행이 지워진 뒤에도 남는 것이 이 표시다.

### `seminars`

| 필드                                                      | 설명                                                                                                                                                            |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`, `semester`, `semesterPinned`                     | 학기는 일정에서 자동 도출, 관리자가 직접 정하면 고정                                                                                                            |
| `description`, `note`                                     | 소개글과 비고는 별개                                                                                                                                            |
| `presenterIds[]`, `externalSpeakers[]`, `presenterEmails` | 회원 발표자(0명 가능 — 외부 연사만 있으면 신청자가 관리), 외부 연사 `{speakerId, name, affiliation, bio, email}` 사본, 회원 발표자별 연락 이메일 (D-000276~285) |
| `kind`, `durationMinutes`, `prerequisites`                | 정기/비정기(이주분은 `null`), 소요 시간(분, 10–600 또는 `null`), 선수 지식. 승인 시 신청에서 구분·선수 지식을 복사, 기록 편집기에서 수정                        |
| `announce`                                                | 공지 대상인가. 관리자가 직접 만든 기록은 `false` — 공개·일정 변경·취소 메일을 보내지 않는다                                                                     |
| `materials[]`, `photos[]`, `posterKey`                    | `assets` 버킷 키                                                                                                                                                |
| `publicationStatus`                                       | `unscheduled → scheduled → published`, `cancelled`. **필수, 기본값 없음** — 옛 행의 "없으면 공개" 규칙은 마이그레이션이 디스크에 한 번 적었다                   |
| `schedule`                                                | `{startsAt, startTime("HH:mm" 또는 모름=null), endsAt, location}` — 의도된 일정의 원천                                                                          |
| `announcedAt`                                             | 전체 공지를 실제로 보낸 시각 (중복 공지 방지 앵커)                                                                                                              |
| `activityId`                                              | 공개 시 연결. 미공개·취소 세미나는 이 활동을 회원·공개 화면에서 가린다                                                                                          |

## 스터디

### `study-requests`

`title, textbook, description, semester, requesterId, status, createdAt`.

### `studies`

`organizerIds[]`(현재 불변식: 1명), `participantIds[]`, `pendingParticipantIds[]`, `pendingTransfer`,
`transferHistory[]`, `schedule[]`(폐기 — 기존 문서 검증용으로만 남음, 아무도 읽지 않음), `photos[]`,
`status(recruiting|ongoing|finished|cancelled)` — `cancelled`는 모집 중에 끝난(한 번도 진행하지 않은) 스터디.
종료·취소된 스터디는 불변이다(출석 정정과 관리자 기록 편집만 예외, #4/#20).

## 기타

- `gallery-dinner` — `year, photos[], activityId`.
- `mail-templates` — 코드 기본 문구의 오버라이드 (`key, subject, body, enabled, previous`).
- `mail-rules` — 이벤트 → 템플릿 → 수신자(`party|admins|executives|members-opted-in`) 규칙.
  `members-opted-in`은 이번 학기 등록 회원과 동문 중 수신 동의자다 — 탈퇴 유예 중인 회원은 제외.
- `mail-variables` — 전 템플릿 공용 `{{key}}` 값.
- `mail-rule-history` — 이벤트별 직전 규칙 세트 (되돌리기 1단계).
- `mail-broadcasts` — 외부 메일(.eml) 전체 공지 발송 기록 (`messageId, subject, sentBy, startedAt, finishedAt,
recipientCount, batchesSent, batchesFailed, status(sending|sent|partial|failed)`). 같은 `messageId`는
  `failed`일 때만 다시 보낼 수 있다. 본문·수신자 주소는 저장하지 않는다 (snumps-webpage/D-000125).
- `mail-broadcast-drafts` — `.eml` 업로드 한 건마다 하나인 편집 초안 (`s3Key, messageId, subject, removedAttachments,
savedBy, savedAt`). 본문 HTML은 staging의 `<확장자 뗀 키>/draft.html`에 있다.
- `role-titles` — 커스텀 임원 직위 (기본 직위는 코드).
