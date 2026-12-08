# 성능 최적화 기록 (Performance Notes)

> **성격**: 적용된 성능 최적화의 **무엇을·어떻게·왜**를 남기는 살아있는 문서.
> 새 최적화가 들어가면 여기에 절을 추가한다. 되돌리는 방법도 함께 적는다.

## 1. 아카이브 사진 — Vercel 이미지 최적화 (2026-08-30)

### 문제

공개 갤러리 그리드(`/archive/gallery`)가 Supabase Storage의 **원본 사진을
그대로** 로드했다. 원본은 장당 1~2MB(실측 1,576KB), 43장 그리드면 총 60MB+ —
로딩이 눈에 띄게 느렸다.

### 선택한 방식

**그리드 = 저화질 변환본, 클릭(상세) = 원본.** 변환본은 저장하지 않고 Vercel
내장 이미지 최적화(`/_vercel/image`)로 **요청 시 엣지에서 생성**한다.

- 원본 파일은 어떤 경우에도 변형·복제하지 않는다 (assets 버킷 그대로).
- 변환: 요청 폭에 맞춘 리사이즈 + WebP 인코딩, 결과는 Vercel CDN에 캐시
  (`minimumCacheTTL` 24시간). 처음엔 30일이었으나, 자산 접근을 취소·삭제로 회수할 수 있게 된 뒤로는 이 값이
  곧 "회수가 늦게 듣는 기간"이라 줄였다 — 원본(`/media`)은 즉시 막혀도 파생본은 캐시 만료까지 남는다.
- 원본은 `/media/<key>`(권한 확인 프록시, 같은 출처)로 오고, `thumbUrl`은 그 상대 경로도 최적화에 태운다.
- 실측 효과: 동일 사진 **1,576KB → 18.6KB** (640px WebP, 약 1/85).

### 구성 요소 (수정 지점)

| 파일                                                     | 역할                                                                                                                                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `svelte.config.js` → `adapter({ images: … })`            | 최적화 허용 도메인(prod/dev Supabase)·사이즈(480/640/960/1280)·포맷(webp)·캐시 TTL 선언. 빌드 시 `.vercel/output/config.json`의 `images`로 내려간다                                  |
| `src/lib/image.ts`                                       | `thumbUrl(src, width, q)` — `/_vercel/image?url=…&w=…&q=…` 래퍼. `thumbSrcset(src)` — 480/640/960 srcset 문자열. **dev에서는 둘 다 원본으로 폴백** (로컬엔 최적화 엔드포인트가 없음) |
| `src/routes/(public)/archive/+layout.server.ts`          | 갤러리 아이템의 `thumbnailUrl`만 `thumbUrl(원본, 640)`으로. `displayUrl`(클릭 대상)은 원본 유지                                                                                      |
| `src/routes/(public)/archive/gallery/+page.svelte`       | `<img srcset sizes loading="lazy" decoding="async">` — 브라우저가 그리드 칸 폭(3열 33vw / 2열 50vw / 1열 100vw)에 맞는 크기만 받는다                                                 |
| `src/routes/(public)/archive/seminars/[id]/+page.svelte` | "3. 활동 사진" 섹션 신설 — 960px 변환본 2열 그리드, 클릭 시 원본 새 탭                                                                                                               |

### 왜 사전 생성 썸네일이 아니라 이 방식인가

- 스토리지 중복 0 (무료 플랜 1GB 한도 보호), 기존 57장 배치 변환 불필요.
- 업로드/이주 파이프라인 무수정 — **앞으로 올라오는 사진도 자동 적용**.
- 대신 Vercel 의존이 생기지만, 배포 자체가 Vercel이라 추가 결합이 아니다.

### 제약·주의

- **Hobby 플랜 한도**: 이미지 최적화는 원본 이미지 종수 기준 무료 구간이
  있다(수천 장 규모). 현재 57장 + 완만한 증가라 여유가 크지만, 한도 경고가
  오면 아래 "롤백/전환"으로 사전 생성 방식 전환.
- `thumbUrl`의 width는 반드시 `svelte.config.js`의 `images.sizes` 값 중
  하나여야 한다 — 목록 밖 값은 400 에러.
- 새 Supabase 프로젝트(리전 이전 등)가 생기면 `images.domains`에 추가할 것.

### 롤백/전환 방법

- **끄기**: `src/lib/image.ts`의 두 함수가 항상 `src`를 반환하게 하면 끝
  (호출부는 전부 이 헬퍼만 쓴다).
- **사전 생성 방식으로 전환**: 헬퍼가 `…/thumb/` 경로를 반환하게 바꾸고,
  업로드 승급(`services/uploads.ts`)에 리사이즈 단계 + 기존분 배치 스크립트를
  추가한다. 호출부 수정 불필요.

### 후속 후보 (미적용)

- ~~공개 페이지 응답 ISR/캐시~~ → **후보에서 제외.** 2026-09-01 교차 유출 사고로 ISR이 제거됐고
  (`9035cad`), 결정 C-17로 프리렌더도 제거됐다. HTTP 캐시 재도입은 유출 원인의 플랫폼 측 규명
  이후에만 검토한다 (`API-SPEC` §1-4 v0.8).
- ~~아카이브 레이아웃 로드 분해~~ → **적용 완료** (`archive-lists.ts`로 페이지별 필요 테이블만 조회).
- ~~대시보드 로드 병렬화·프로젝션 축소~~ → **적용 완료** (2절).

## 2. 서버·DB·캐시·프론트엔드 효율화 (2026-12-08)

### 적용 항목

- **요청/캐시 계층**:
  - `hooks.server.ts`: `memoizeAuthHandle`로 요청당 `locals.auth()` 중복 JWT 복호화 제거, `cacheShield` 최선두 배치.
  - `data/tables.ts`: 콜드 스타트 `fetchRows`에서 중복 `readVersion` RTT 제거(직접 `readDoc`), `versionCache` 200건 LRU 상한, `getTableFresh`의 조건부 버전 재사용, `PII_TABLES`의 `localOnly` 격리.
  - `cache.ts`: `deepFreeze` 이미 동결된 객체 조기 탈출, L1 우선 히트, Redis HIT 시 `localTtlMs` 보존, 세대 토큰 기반 스테일 덮어쓰기 방지.
- **서버 핫패스 & 알고리즘**:
  - `+layout.server.ts` / `public/archive.ts`: 루트 레이아웃 병렬화 및 `getCurrentPublicExecutives()` 도입(최신 학기만 직렬화, 탈퇴 임원 없을 시 `executive-profiles` 미로드).
  - `domain/member-activity.ts`: `createMemberActivityLookup` 단일 패스 역인덱스로 회원 명단·자동 승급 집계를 $O(M \times (A+S+St))$에서 $O(A+S+St + \text{참여수})$로 단축.
  - `services/seminar-series.ts`: 읽기 경로에서 미연결 세미나가 있을 때만 `linkStandaloneSeminars()` 호출.
  - `services/executive-profiles.ts`: `Map` 인덱싱 적용, `hasExecutiveHistory`를 5표 → 2표 읽기로 축소.
  - `(public)/+page.server.ts`, `(admin)/admin/+page.server.ts`, `admin/{activities,studies,members}/+page.server.ts`: 워터폴 `Promise.all` 병렬화, 중복 큐·디렉터리 조회 제거, $O(N^2)$ 탐색을 `Map`으로 치환.
  - `mail/broadcast/send.ts`: `previewBroadcast` 중복 HTML 정화 제거 및 `signPreviewImages` 병렬화.
  - `data/storage.ts`: `readStagedHead`가 `subarray` 대신 `slice`를 반환해 대용량 `ArrayBuffer` 즉시 GC 허용.
- **SQL 계층 (`20261208000000_efficiency_and_atomicity.sql`)**:
  - `flow_link_seminar_series` 및 `app_preserve_seminar_session_metadata` 트리거의 $O(N^2)$ `app_find` 루프를 `jsonb_object_agg` 기반 $O(N)$ 조회로 교체, no-op 시 `touched: []` 반환.
  - `flow_study_mutation` 중복 `app_require_actor` 제거 및 no-op `app_put` 생략, `flow_admin_study_session` 출석 배열 순서 결정화, `flow_create_event_with_activity`로 활동+이벤트 생성 원자화.
- **프론트엔드 렌더링**:
  - `admin/activities/+page.svelte`: 닫힌 `<details>` 카드의 전체 명부 체크박스 지연 마운트 + `Map` 파생 조회.
  - `admin/seminars/+page.svelte`: 상태별 10회 반복 필터를 단일 `$derived` 그룹화로 통합.
  - `archive/activities/+page.svelte`, `AdminStudyParticipantEditor.svelte`, `DashboardActivityLedger.svelte`: 검색 인덱스·날짜 포맷터 호이스팅 및 중복 상태 계산 제거.

### 롤백 방법

- TS/Svelte 변경은 해당 커밋 단위로 `git revert` 가능.
- SQL 마이그레이션 `20261208000000`은 기존 함수의 시그니처와 반환 계약을 유지(단 `flow_create_event_with_activity` 신규 추가)하므로, 롤백 시 이전 마이그레이션 함수 정의를 재적용하고 `events.ts`의 `createEventWithActivity`를 되돌리면 된다.

## 3. 리전 정렬·배칭 RPC·SSR 경량화·관계형 인덱스 핫패스 (2026-12-08)

### 적용 항목

- **Vercel 서버리스 리전 고정 (`svelte.config.js`)**:
  - 기존 프로덕션 함수가 `iad1`(미국 동부)에서 실행되어 Supabase Tokyo(`ap-northeast-1`)와 태평양 횡단 왕복이 발생하던 병목을 제거하기 위해 `adapter({ regions: ["hnd1"] })`로 도쿄 리전에 고정(`.vc-config.json` 검증 완료).
- **다중 테이블 조건부 일괄 조회 (`20261208010000_batch_table_read.sql`, `data/tables.ts`)**:
  - `flow_read_tables(p jsonb)` RPC + `tables.ts` 자동 microtask 배칭을 도입해 동시 `getTable`/`getTableFresh` 미스 N건을 단일 PostgREST 왕복(1 RTT)으로 병합.
  - 버전이 동일한 테이블은 `doc` 전송과 Zod 재디코딩을 생략하고, 변경된 테이블은 별도 2차 RTT 없이 같은 응답에서 수신.
- **공개 SSR DOM 경량화 및 공용 자산 정리**:
  - `/members/+page.svelte`: 데스크톱 테이블과 모바일 카드 이중 SSR 마크업을 단일 반응형 시맨틱 테이블로 통합해 SSR DOM 크기를 절반 가까이 절감.
  - `src/lib/manuscript.css`: 0-특이도(`:where(...)`) 공용 페이지·배너·관리자 레코드 편집기 기본 스타일을 수합해 29개 Svelte 파일의 중복 CSS 제거.
  - `src/lib/domain/date-format.ts`: 10개 컴포넌트에서 렌더당 생성되던 `Intl.DateTimeFormat`을 모듈 단위 캐시 싱글턴으로 통합.
- **관계형 Postgres 정규화 Phase 1 (`20261208020000_relational_normalization.sql`, [설계 명세](specs/2026-12-08-relational-normalization-design.md))**:
  - 24개 정규화 테이블(`rel_*`)·B-tree/부분 인덱스·deny-all RLS·트랜잭션 동기화 트리거·멱등 백필 구축.
  - `resolveMember()` → `flow_resolve_member_by_email` (3개 전체 테이블 스캔 → 단일 인덱스 조회 ~300B).
  - `hasApplication()` → `flow_has_application_by_email` (전체 스캔 → `lower(email)` 인덱스 `EXISTS`).
  - `listPendingQueues()` → `flow_list_pending_attendance` (`1 + N` 큐 조회 → `status = 'pending'` 부분 인덱스 단일 조회).

### 롤백 방법

- 리전·프론트엔드·캐시 배칭 변경은 커밋 단위 `git revert` 가능.
- `20261208010000`·`20261208020000`은 기존 `app_tables`/`app_queues` 계약과 32개 기존 `flow_*` 함수를 그대로 유지하는 무중단 Expand 마이그레이션이므로, 앱 코드만 이전 커밋으로 되돌려도 기존 문서 경로로 즉시 복귀한다.
