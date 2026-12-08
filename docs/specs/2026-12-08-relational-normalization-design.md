# Relational Postgres Normalization Design Spec

- **Date:** 2026-12-08
- **Branch:** `refactor/codebase-efficiency`
- **Status:** Approved (Phase 1 implementation in progress)

## 1. 목표

SNUMPS 웹페이지의 데이터 계층은 Notion 이주 시점(2026-09)에 채택한 version-CAS JSONB 문서 저장소(`app_tables` 23개 행, `app_queues` 이벤트별 행) 위에 구축되어 있다. 이 구조는 초기 이주에는 단순했지만 다음 구조적 병목을 만든다:

1. **인증·권한 핫패스 전체 테이블 스캔:** 모든 인증 요청(`hooks.server.ts` → `resolveMember`)이 `private-info`·`members`·`registrations` 전체 문서를 읽고 디코딩한다.
2. **관리자 대시보드 N+1 큐 조회:** `listPendingQueues()`가 `listQueueIds()` 후 모든 이벤트 큐를 개별 조회한다.
3. **인덱스·행 단위 조회 부재:** `email`, `member_id`, `term`, `path_id`, `series_id`, `study_id`, `status` 등 핵심 조회 키에 Postgres B-tree 인덱스가 없다.
4. **무중단 배포 제약(`scripts/ops/release-prod.sh`):** 6단계(`db push`)와 7~8단계(Vercel 승격) 사이에 구 배포 인스턴스가 잠시 `app_tables`에 계속 쓰기 작업을 수행한다. `app_tables`를 즉시 삭제하는 단일 컷오버는 배포 중 500 장애를 유발한다.

따라서 **Expand-and-Contract(2단계 무중단 정규화)** 전략을 채택한다:

- **Phase 1 (본 마일스톤 구현):** 24개 정규화 관계형 테이블(`rel_*`)과 B-tree 인덱스·deny-all RLS를 생성하고, `app_tables`/`app_queues` 쓰기 시 동일 트랜잭션에서 자동 동기화하는 트리거와 멱등 백필(`app_sync_relational_all`)을 구축하며, 핵심 핫패스 조회를 인덱스 기반 SQL RPC로 전환한다.
- **Phase 2 (후속 계약 단계):** Phase 1 운영 배포 완료 및 구 인스턴스 완전 퇴역 후, `flow_*` 쓰기 경로를 `rel_*` 직접 행 잠금(`FOR UPDATE`)으로 전환하고 `app_tables`/`app_queues`를 제거한다.

## 2. 기술 스택

- **Database:** Supabase Postgres 15+ (운영/개발) 및 PGlite (로컬 개발·Vitest 스냅숏 — 동일 SQL 마이그레이션 실행)
- **App Runtime:** SvelteKit 2 (Svelte 5 Runes), TypeScript strict, Zod 3, Vercel `nodejs24.x` (`regions: ["hnd1"]`)
- **Access Control:** Postgres RLS deny-all(정책 0개) + `service_role` 전용 RPC (`revoke all ... from public, anon, authenticated`)

## 3. 명령

- **타입/스벨트 검사:** `./node_modules/.bin/svelte-kit sync && ./node_modules/.bin/svelte-check --tsconfig ./tsconfig.json --threshold error`
- **린트/포맷:** `./node_modules/.bin/eslint . && ./node_modules/.bin/prettier --check --ignore-unknown .`
- **테스트:** `./node_modules/.bin/vitest run --maxWorkers=2`
- **프로덕션 빌드:** `./node_modules/.bin/vite build`
- **릴리스 체크 검증:** `./node_modules/.bin/vitest run src/lib/server/data/release-management-checks.test.ts`

## 4. 프로젝트 구조

| 경로                                                              | 역할                                                                                                       |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `supabase/migrations/20261208020000_relational_normalization.sql` | 24개 `rel_*` 테이블 DDL, 인덱스, deny-all RLS, 트랜잭션 동기화 트리거, 멱등 백필, 인덱스 기반 조회 RPC 4종 |
| `src/lib/server/data/store.ts`                                    | Supabase RPC 호출 래퍼 (`resolveMemberByEmail`, `hasApplicationByEmail`, `listPendingAttendance`)          |
| `src/lib/server/data/store-memory.ts`                             | PGlite 구현 및 `__reset()` 내 `rel_*` 테이블 초기화                                                        |
| `src/lib/server/guards/resolve-member.ts`                         | 인증 핫패스를 `flow_resolve_member_by_email` / `flow_has_application_by_email` 인덱스 조회로 전환          |
| `src/lib/server/data/tables.ts`                                   | `listPendingQueues()`를 `flow_list_pending_attendance` 단일 인덱스 조회로 전환                             |
| `src/lib/server/data/relational-normalization.test.ts`            | 백필·트리거 동기화·인덱스 조회 RPC·권한 잠금·오류 격리 검증 테스트                                         |
| `scripts/ops/release-prod.sh`                                     | `EXPECTED_MIGRATIONS`, `BACKFILLS`, `flow_fns` 카운트 및 `rel_*` 무결성 확인 쿼리 동기화                   |

## 5. 설계

### 5.1 정규화 테이블 매핑 (24개 테이블)

모든 테이블은 `payload jsonb not null`에 정규 스키마 행 전체를 보존하면서 조회·조인·필터에 쓰이는 핵심 속성을 타입 컬럼과 B-tree 인덱스로 투영한다. (`id` 외 컬럼은 테스트의 비정상 raw doc fixture가 트리거를 깨지 않도록 안전하게 nullable 처리하며, 도메인 스키마 유효성은 Zod 읽기/쓰기 게이트와 `flow_*` 검증이 강제한다.)

| 기존 문서/큐            | 정규화 테이블               | PK      | 주요 인덱스 컬럼                                                                 |
| ----------------------- | --------------------------- | ------- | -------------------------------------------------------------------------------- |
| `members`               | `rel_members`               | `id`    | `status`, `is_admin`, `is_alumni`, `legacy_member_id`                            |
| `legacy-members`        | `rel_legacy_members`        | `id`    | `status`, `name`                                                                 |
| `private-info`          | `rel_private_info`          | `id`    | `lower(email)`, `member_id`                                                      |
| `legacy-private-info`   | `rel_legacy_private_info`   | `id`    | `lower(email)`, `member_id`                                                      |
| `registrations`         | `rel_registrations`         | `id`    | `(member_id, term)`, `term`                                                      |
| `applications`          | `rel_applications`          | `id`    | `lower(email)`, `created_at`                                                     |
| `role-titles`           | `rel_role_titles`           | `id`    | `title`                                                                          |
| `executive-profiles`    | `rel_executive_profiles`    | `id`    | `member_id`                                                                      |
| `seminar-series`        | `rel_seminar_series`        | `id`    | `title`                                                                          |
| `seminars`              | `rel_seminars`              | `id`    | `(series_id, session_no)`, `(publication_status, semester)`, `activity_id`       |
| `seminar-requests`      | `rel_seminar_requests`      | `id`    | `status`, `requester_id`, `created_at`                                           |
| `speakers`              | `rel_speakers`              | `id`    | `name`, `lower(email)`                                                           |
| `studies`               | `rel_studies`               | `id`    | `(status, semester)`                                                             |
| `study-requests`        | `rel_study_requests`        | `id`    | `status`, `requester_id`, `semester`                                             |
| `activities`            | `rel_activities`            | `id`    | `study_id`, `type`, `starts_at`                                                  |
| `events`                | `rel_events`                | `id`    | `path_id`, `activity_id`, `study_id`, `status`                                   |
| `gallery-dinner`        | `rel_gallery_dinner`        | `id`    | `year`, `activity_id`                                                            |
| `mail-templates`        | `rel_mail_templates`        | `id`    | `key`                                                                            |
| `mail-rules`            | `rel_mail_rules`            | `id`    | `(event, enabled)`                                                               |
| `mail-rule-history`     | `rel_mail_rule_history`     | `event` | `updated_at`                                                                     |
| `mail-variables`        | `rel_mail_variables`        | `id`    | `key`                                                                            |
| `mail-broadcasts`       | `rel_mail_broadcasts`       | `id`    | `message_id`, `status`, `started_at`                                             |
| `mail-broadcast-drafts` | `rel_mail_broadcast_drafts` | `id`    | `message_id`, `saved_at`                                                         |
| `app_queues`            | `rel_attendance_records`    | `id`    | `(event_id, status)`, `status` (partial `WHERE status = 'pending'`), `member_id` |

### 5.2 트랜잭션 동기화 및 멱등 백필

- `app_sync_relational_table(p_name text, p_doc jsonb)` 및 `app_sync_relational_queue(p_event_id text, p_doc jsonb)`:
  - `schemaVersion = '1'`이고 `jsonb_typeof(doc -> 'rows') = 'array'`일 때만 동기화한다(테스트용 손상 raw doc 무시).
  - 집합 차분(set-based upsert + delete): 변경된 행만 `ON CONFLICT DO UPDATE WHERE payload IS DISTINCT FROM EXCLUDED.payload`, 삭제된 행만 `DELETE ... WHERE id NOT IN (...)`.
- `AFTER INSERT OR UPDATE OR DELETE` 트리거를 `app_tables`와 `app_queues`에 부착한다.
  - `mutate()`, 33개 `flow_*` RPC, 구 배포 인스턴스의 쓰기, 테스트의 `__putRawDoc()` 모두 동일 트랜잭션 내에서 자동으로 `rel_*`에 반영된다.
- 마이그레이션 마지막에 `select app_sync_relational_all();`를 실행해 기존 프로덕션/개발 데이터를 무손실 백필한다(멱등).

### 5.3 인덱스 기반 핫패스 조회 RPC (Phase 1)

| RPC                                      | 대체 대상                                                                            | 성능 효과                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `flow_resolve_member_by_email(p jsonb)`  | `resolveMember()`의 3개 전체 테이블(`private-info`, `members`, `registrations`) 스캔 | `lower(email)` + PK + `(member_id, term)` B-tree 인덱스 3회 조회 (~300B 응답, < 1ms) |
| `flow_has_application_by_email(p jsonb)` | `hasApplication()`의 전체 `applications` 테이블 스캔                                 | `lower(email)` 인덱스 `EXISTS` 조회                                                  |
| `flow_list_pending_attendance(p jsonb)`  | `listPendingQueues()`의 `listQueueIds()` + N개 `getQueue()` (N+1)                    | 부분 인덱스(`status = 'pending'`) 단일 SQL 조회                                      |
| `flow_get_event_by_path(p jsonb)`        | `/events/[id]/[type]` 체크인 경로의 전체 `events` 스캔                               | `path_id` B-tree 인덱스 단일 행 조회                                                 |

모든 신규 `flow_*` 및 `app_*` 함수는 `public`, `anon`, `authenticated`에서 `REVOKE ALL`하고 `service_role`에만 `EXECUTE`를 부여한다.

### 5.4 보안 & 캐시 계약

- **C-17 (`no-store`) 유지:** 어떤 공개/회원 응답도 HTTP 캐시하지 않는다.
- **PII 격리:** `rel_private_info`, `rel_legacy_private_info`, `rel_applications`, `rel_speakers`는 모두 RLS deny-all이며, `resolveMember` 결과는 요청 스코프 `event.locals.member`에만 존재한다(Redis 미저장).
- **장애 의미론:** 스토어 불가 시 기존과 동일하게 `AppError("SERVICE_UNAVAILABLE")` (503)으로 매핑된다.

## 6. 코드 스타일

- SQL 함수는 `set search_path = public` 명시, 권한 잠금은 기존 마이그레이션(`20261208000000`)과 동일한 `do $$ ... $$` 패턴 준수.
- TypeScript strict, 반환 타입 명시, Zod 스키마로 RPC 반환 행 검증(손상 데이터 조용히 통과 금지).
- 기존 마이그레이션 파일(`20260901000000`~`20261208010000`)은 절대 수정하지 않는다.

## 7. 테스트 전략

1. **기존 전체 테스트(2,030+개):** PGlite 스냅숏이 신규 마이그레이션을 포함한 채 모든 테스트 통과.
2. **릴리스 검증 테스트(`release-management-checks.test.ts`):** `flow_fns` 카운트, `anon`/`authenticated` 실행 차단, `rel_*` 행 수 일치 검증.
3. **신규 단위·통합 테스트(`src/lib/server/data/relational-normalization.test.ts`):**
   - 24개 테이블 전부 생성·RLS 활성화 확인.
   - `mutate()` / `flow_*` / `mutateQueue()` / `__putRawDoc()` 변경이 `rel_*`에 즉시 반영·삭제되는지 확인.
   - `app_sync_relational_all()` 멱등 백필 확인.
   - `flow_resolve_member_by_email` (정회원/준회원/동문/탈퇴/미등록/대소문자 이메일) 정확성 및 Zod 검증 확인.
   - `flow_has_application_by_email` 대소문자 무시 일치 확인.
   - `flow_list_pending_attendance` 다중 이벤트 중 `pending`만 정확히 그룹핑하고 `approved`/`rejected` 제외 확인.
   - `flow_get_event_by_path` 인덱스 조회 확인.
   - 스토어 장애 시 `SERVICE_UNAVAILABLE`(503) 전파 확인.

## 8. 경계 (Non-Goals / Out of Scope in Phase 1)

- Phase 1에서 `app_tables` / `app_queues` 테이블을 삭제하지 않는다(무중단 배포 안전성 및 롤백 보존).
- 프로덕션 Supabase push(`supabase db push`) 및 Vercel 배포(`vercel deploy`)는 본 작업 범위 밖이며, 사용자 승인 후 `scripts/ops/release-prod.sh`로 수행한다.
- `audit_log` 테이블 구조 및 `audit_log_immutable` 트리거는 변경하지 않는다.

## 9. 성공 기준

1. `20261208020000_relational_normalization.sql`이 PGlite에서 0 오류로 적용되고 24개 `rel_*` 테이블과 모든 인덱스·RLS·트리거가 생성된다.
2. `resolveMember()`, `hasApplication()`, `listPendingQueues()`가 인덱스 기반 관계형 RPC를 통해 동작하며 기존 모든 인증/가입/관리자 대시보드 테스트를 100% 통과한다.
3. 5개 CI QA 게이트(`prettier`, `eslint`, `svelte-check`, `vite build` + PGlite 번들 미포함 확인, `vitest run --maxWorkers=2`)가 전부 통과한다.
4. `scripts/ops/release-prod.sh`의 `EXPECTED_MIGRATIONS`, `BACKFILLS`, `flow_fns`, 확인 쿼리가 완전히 동기화된다.

## 10. Open Questions / Phase 2 후속 과제

- **Phase 2 계약 시점:** Phase 1 운영 배포 후 구 Vercel 배포 트래픽이 완전히 종료되고 `rel_*` 정합성 확인이 완료되면, 별도 마일스톤에서 `flow_*` 쓰기와 `mutate()`를 `rel_*` 직접 행 잠금(`FOR UPDATE`)으로 전환하고 `app_tables`/`app_queues`를 단계적으로 퇴역시킨다.
