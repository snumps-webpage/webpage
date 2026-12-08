# Spec: 권한 중앙화와 위험 경로

상태: 전체 role/grant 중앙화는 검토용 제안. 조사일 2026-11-11. 보안 보강의 로컬 구현은 D-000274로 승인되었으며 결과·운영 미적용 범위는 [대응 계획](../plans/2026-11-11-authorization-remediation.md)에 기록한다.

## 목표와 범위

회원·관리자 기능이 동일한 서버 권한 판정 계약을 사용하고, 운영자는 등록된 권한을 역할별로 선택할 수 있게 한다. 기능이 요구하는 권한과 실제 부여 설정을 분리한다. 공통화는 판정을 모으는 것이며, 대상별 소유·조직자 관계 검사와 업무 제약은 유지한다.

이번 산출물은 설계, 위험 분석, 공개 자료 조사와 KB 등록이다. 회칙 편집기, DB migration, 실행 코드, 새 의존성, 운영 권한 변경은 범위 밖이다.

## 초기 조사에서 확인한 구조

- `src/lib/server/core/capabilities.ts`: member.view / member.participate / member.self. 등록·동문·탈퇴 상태로 파생한다.
- `src/lib/server/guards/zone.ts`: 회원 쓰기 경로 중앙 표. 누락된 회원 경로는 PARTICIPATE를 요구하므로 미등록 작업 자체를 거부하는 것은 아니다. 관리자 zone은 isAdmin 검사. API는 handler에 검사를 위임한다.
- `src/lib/server/auth-guards.ts`: ensureAdmin / handleAdminAction / requireCapability / requireCapabilityAction 공통 도우미. 조직자 대상 검사도 별도로 있다.
- `src/lib/server/services/members-admin.ts`: 관리자 부여·회수, 자기 회수와 마지막 관리자 회수 방지, 감사 기록. setAdmin 자체가 호출자의 관리자 여부를 다시 판정하는 구조는 아니며 route wrapper에 의존한다.
- `src/lib/server/guards/resolve-member.ts`: 세션 이메일로 회원을 찾고 권한을 구성한다. 회원 행 이전의 bootstrap 예외가 있다. 테이블 캐시를 사용한다.
- `supabase/migrations/20261103000100_seminar_series.sql`: 일부 flow는 실제 회원의 isAdmin·탈퇴 상태를 DB 안에서 검사한다.
- `src/lib/server/data/supabase.ts`와 `supabase/migrations/20260901000000_documents.sql`: 서버 secret key 경로, publishable 역할의 RLS 기본 거부. secret key에는 RLS가 사용자별 권한 경계가 되지 않는다.

운영 환경을 조회하거나 현재 배포의 모든 endpoint가 안전하다고 확인한 결과는 아니다.

## 접근안 비교

| 안                                  | 장점                                                                | 한계                                                |
| ----------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------- |
| 기존 isAdmin과 회원 capability 유지 | 전환 부담이 작음                                                    | 관리자 업무 분리와 세부 설정 불가                   |
| 앱 내부 중앙 policy와 역할별 grant  | 기존 TypeScript·SQL flow에 연결 가능, 한 권한 목록으로 설정 UI 제공 | DB와 앱 간 계약·최신성·전체 진입점 이행 필요        |
| 외부 권한 서비스 도입               | 별도 정책 운영과 관계 기반 모델 제공 가능                           | 외부 장애·동기화·운영 부담 추가, 현재 필요성 미확인 |

제안은 앱 내부 중앙 policy다. 외부 서비스가 더 안전하다는 가정은 두지 않는다. 역할 이름·담당자·부여 범위는 사용자 확정 전이다.

## 설계 제안

### 권한 목록과 저장

권한 ID·설명·대상 종류·허용 가능한 scope·민감도·업무 제약을 코드의 catalog에 정의한다. 운영 화면에서 임의 권한 ID나 실행식을 만들 수 없게 한다. 새 기능은 catalog와 operation 연결을 코드 검토로 추가하고 기본 부여는 비어 있게 한다.

역할, 회원별 역할 배정, 역할별 permission/scope grant, policy revision을 영속 저장한다. JSONB 문서 저장과 기존 transaction flow를 활용할지 별도 SQL 테이블로 둘지는 구현 전 비교·확정한다. 권한 변경·revision 증가·감사 증거는 같은 원자적 transaction에 둔다. 초기 제안은 allow-only이며 개인별 override·임의 deny 우선순위는 도입하지 않는다. 여러 역할은 유효 grant의 합집합으로 평가하되 탈퇴·대상·업무 제약은 합집합 이후에도 적용한다.

예시 ID는 charter.edit, charter.publish, studies.manage, seminars.manage, members.private.read, members.private.update, mail.broadcast.send, authorization.manage다. 최종 분해와 역할별 배정표는 미결이다. 회칙 권한은 미래 기능용이며 연결된 기능이 생기기 전에는 UI에서 활성 기능으로 표시하지 않는다.

### 공통 판정 계약

서버 내부의 개념 계약은 authorize(subject, operation, resource, context)다. subject는 검증된 세션에서 구성하고, resource는 서버가 canonical ID로 읽는다. 브라우저가 보낸 actorId·isAdmin·capabilities·ownerId는 권한 증거가 아니다.

결과는 allow / deny / unavailable로 구분한다. deny는 신원 없음·권한 없음·대상 범위 불일치·상태 제약을 내부 코드로 구별한다. unavailable은 저장소/정책 조회 실패이며 허용하지 않고 503으로 응답한다. 알 수 없는 operation·scope·정책 버전은 거부 또는 배포 설정 오류로 처리하며 기존 isAdmin fallback으로 허용하지 않는다. 판정 결과는 대상·작업·revision에 묶이고 다른 대상에 재사용하지 않는다.

UI는 서버가 제공한 표시용 권한만 사용한다. UI 상태는 서버 실행 허가가 아니다. 공개 페이지 접근과 공개 필드 projection도 명시적 operation으로 표현한다. 401/403/404 응답 구분은 기존 제품 계약을 존중하되 비공개 대상 존재 여부를 불필요하게 노출하지 않는다.

### 집행 지점과 데이터 흐름

요청 → 세션 검증 → operation 식별 → 최신 subject/정책 및 대상 조회 → 중앙 판정 → 서비스/flow의 쓰기 직전 재검사 → 원자적 변경과 감사 → 허용된 응답 필드만 직렬화.

route registry는 페이지 load·named action·HTTP method·API handler를 operation에 연결한다. public·cron·webhook·auth callback도 명시적 분류를 요구한다. 경로만 등록하고 같은 경로의 모든 action을 동일 허가로 처리하지 않는다. 스케줄 작업은 사용자 대신 제한된 system principal과 고유 인증을 사용한다.

앱과 DB가 서로 다른 정책 원본을 갖지 않게 한다. catalog/operation 계약은 검토된 버전 산출물로 SQL과 TypeScript에 반영하고, grant/revision은 동일 저장 원본에서 읽는다. RPC는 서버가 검증한 actor ID를 전달하고 DB는 저장된 grant·대상·상태를 확인한다. DB 재검사는 신뢰된 서버가 악의적으로 다른 actor를 사칭하는 것까지 막지 못한다. anon/authenticated의 RPC EXECUTE 제한과 secret key 보호가 별도 경계다.

최종 쓰기 권한·대상 소속·정책 revision 확인은 쓰기와 같은 transaction/lock 순서 안에 둔다. 공용 mutate/CAS의 무제한 우회 호출이 가능한 상태를 중앙화 완료로 간주하지 않는다. DB 판단은 별도 수작업 정책 복제보다 공통 계약과 parity 시험으로 관리한다.

### 대상과 상태 조건

self / organized / any 같은 scope를 기능에 맞게 제한한다. 조직자 ID와 legacy ID 매핑은 신뢰된 회원 연결에서 해석한다. 클라이언트가 대상을 바꾸면 다시 판정한다. bulk 작업은 모든 항목을 검사하며 하나라도 미허용이면 원자적 거부하는 안을 제안한다.

회원 등록·동문·탈퇴로 파생되는 기존 권한은 우선 보존 대상으로 둔다. 참여 capability와 조직자 관계가 모두 필요한 행위는 둘 다 요구한다. 종료/취소된 스터디에 대한 관리자 예외(D-000251) 등 기존 정책은 명시적 operation 규칙으로 옮긴다. 새 역할이 이 예외를 상속하는지는 사용자 확정 사항이다.

### 권한 관리와 회수

콘텐츠 편집과 authorization.manage는 분리한다. 부여 가능한 권한 집합을 서버에서 제한하고, 자신 또는 자신이 속한 역할을 통한 우회 승격도 검사한다. 마지막 유효 권한 관리자 보호는 동시에 실행되는 변경까지 고려한 transaction 규칙으로 설계한다. 보호 대상 계정의 탈퇴·삭제·역할 비활성·이메일 변경도 같은 불변식을 만족해야 한다.

회수 성공 응답 후 시작되는 민감 작업은 이전 grant로 성공하면 안 된다는 기준을 제안한다. 이미 진행 중인 작업은 쓰기와 동일한 transaction/lock 경계에서 최신 revision을 검사한다. 선형화 기준은 아래 DB 독립 검토 절을 따른다. 단순 TTL 감소만으로 즉시 회수를 주장하지 않는다. 일반 표시용 캐시와 실행용 권한 조회를 분리하며 조회 실패 시 이전 allow로 대체하지 않는다. 장시간 메일 작업은 시작 이후 회수 시 중단/계속 기준이 미결이며, 취소할 수 없는 이미 발송된 메일은 되돌릴 수 없다.

bootstrap은 별도 복구 경로로 명시하고 영구 superuser fallback으로 쓰지 않는다. 최초 관리자 설정·만료·복구·감사·환경 명단 잔존에 의한 재승격을 검토한다. 재인증·이중 승인 여부는 운영 선택이므로 미결이다.

## 초기 위험 경로

| ID  | 진입점 → 위험 자산/권한 상승                             | 제안 방어·검증                                            |
| --- | -------------------------------------------------------- | --------------------------------------------------------- |
| R01 | API/named action 연결 누락 → 보호 작업 직접 호출         | 전체 handler inventory와 미등록 거부, 누락 fixture로 검사 |
| R02 | 대상 ID·legacy ID·bulk 항목 치환 → 타인 기록 변경        | canonical 대상별 scope 검사, 서로 다른 소유자 fixture     |
| R03 | 역할 편집·배정 → 자신에게 권한 관리 grant                | 위임 한계, 자기 역할 변경 검사, 동시 승격 시험            |
| R04 | 회수 뒤 캐시/검사-쓰기 사이 변경 → 과거 allow 재사용     | 실행 최신성, commit 재검사, 다중 instance·동시성 시험     |
| R05 | secret key/RPC/raw mutate → 서버 중앙 가드 우회          | RPC 실행권 제한, 서비스/DB 집행, 우회 경로 inventory      |
| R06 | 앱/SQL 또는 구·신 배포 혼용 → 한쪽만 허용/거부           | revision 계약, 단계별 전환, 구버전 쓰기 차단              |
| R07 | 개인정보 응답·다운로드·서명 URL → 권한 밖 필드·파일 유출 | read/projection/URL 발급/사용 범위 별도 검사              |
| R08 | bootstrap·Preview·cron → 일반 사용자 외 신뢰 경로 오용   | 별도 principal·환경 제한·복구 감사                        |
| R09 | 권한 저장 실패·타임아웃 → 예전 allow fallback            | 503과 fail closed, 상태 오류와 권한 거부 분리             |
| R10 | 마지막 관리자 동시 회수·탈퇴 → 복구 불가                 | 유효 관리자 불변식과 원자적 감사                          |
| R11 | CSRF·저장 XSS → 권한 관리자의 세션으로 요청              | origin/CSRF·본문 정화·권한 관리 재인증 검토               |
| R12 | 감사 실패·민감 필드 기록 → 변경 증거 소실/로그 유출      | 변경과 감사 원자성, 값 대신 최소 식별·변경 요약           |

위 목록은 점검할 시나리오다. 운영에서 악용 재현한 취약점 목록이나 완전성 보증이 아니다. 독립 분석 후 근거와 상태를 갱신한다.

## 전환과 검증 제안

1. 실제 load/action/API/RPC/서명 URL/cron 목록과 기존 권한·대상·부작용을 수집한다. 경로 문자열 검색만으로 전수 검증을 주장하지 않는다.
2. catalog와 기존 동작 대응표를 확정한다. 역할별 grant와 민감 작업을 사용자 검토로 확정한다.
3. 새 모델을 허용 판단에 쓰지 않는 shadow 비교로 도입한다. 기존 판정을 우회하거나 OR로 합치지 않는다.
4. 한 업무 묶음의 read/write/API/SQL을 함께 전환한다. 이전 버전이 권한 설정을 무시하고 쓰지 못하도록 protocol floor를 둔다.
5. 검증된 묶음만 집행으로 전환한다. rollback은 코드뿐 아니라 정책 revision·구버전 쓰기 거부·기존 데이터 보존까지 포함한다. 세부 grant 도입 뒤 옛 isAdmin 허용 모델로 단순 rollback하지 않는다.

시험은 catalog 계약, 정책표 기반 unit, 실제 HTTP/API, DB transaction, 다중 instance 회수·동시 변경, 응답 필드·파일 접근, 권한 저장 실패, bootstrap과 Preview 격리를 포함한다. 기대 결과는 구현의 authorize 결과를 그대로 정답으로 복제하지 않고 승인된 행위/대상 표에서 만든다. 누락·actor 위조·다른 소유자·부분 bulk·알 수 없는 ID·grant 없는 신규 권한·중간 회수를 거부하는 negative 사례를 포함한다.

성공 기준은 연결되지 않은 보호 operation 없음, 대상 범위 이탈 거부, 회수 기준 준수, 권한 변경과 감사의 원자성, 앱/DB 판정 일치, 기존 회원 정책 보존이다. 구현 전 시험 설계이며 통과했다고 주장하지 않는다.

## 기술 스택·구조·명령

현 저장소의 SvelteKit·TypeScript·Zod·Supabase/Postgres·Vitest를 우선 활용한다. 외부 정책 엔진 의존성은 제안하지 않는다. 버전 원본은 package.json/pnpm-lock.yaml이다.

기존 core/capabilities.ts·auth-guards.ts·guards/zone.ts를 중앙 authorization 모듈로 단계적으로 연결하고, route/service/flow를 집행 지점으로 둔다. 정확한 파일 분해는 구현 계획에서 정한다. 코드 스타일은 기존 `hasCapability(caps, cap): boolean`처럼 명시적 입력과 타입을 쓰되 새 서버 계약은 오류와 거부를 구분한다.

기존 명령은 pnpm test / pnpm check / pnpm lint / pnpm build / pnpm dev. 현재 환경에서는 pnpm engine store의 쓰기 제한이 관측되어 이번 설계 작업에서 실행 성공을 전제하지 않는다.

## 미결 운영 선택

- 역할별 권한 배정과 관리 담당자, 개인별 예외가 필요한지.
- 권한 위임 상한·자기 역할 변경·재인증·이중 승인 정책.
- bootstrap 폐쇄·복구 정책. 탈퇴 관리자는 D-000267·270·271로 아래 보완 계약에 확정했다.
- 회수 중 이미 진행 중인 bulk/메일 처리 규칙과 서명 URL 수명.
- 회칙 편집·게시 분리와 과거 버전 보존의 실제 업무 절차.
- 물리 저장 구조와 단계별 전환 순서. 구현 승인 전 확정 필요.

## 근거

공개 자료의 원칙을 이 프로젝트에 적용한 부분은 설계 제안이다. 제품의 안전성이나 도입 효과를 입증한 실험 결과가 아니다.

- S1 [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): 기본 거부, 요청별 서버 검사, 대상 관계와 최소 권한.
- S2 [OWASP Authorization Patterns](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Patterns_Cheat_Sheet.html): 중앙 판정과 자원 근처 집행의 분리, 실패 시 처리.
- S3 [OWASP API1:2023](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/): 객체 ID가 가리키는 대상의 접근 검사.
- S4 [OWASP API5:2023](https://owasp.org/API-Security/editions/2023/en/0xa5-broken-function-level-authorization/): 기능별 접근 통제.
- S5 [AuthZed engineering blog, 2021-02-17](https://authzed.com/blog/new-enemies/): 권한 변경과 콘텐츠 변경 사이 인과 순서. 오래된 개념 설명이며 현재 SDK 계약 근거로 사용하지 않는다.
- S6 [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys): secret key와 RLS 경계.
- S7 [Supabase Database functions](https://supabase.com/docs/guides/database/functions): 함수 보안 모드·search_path·실행권 제한.

## 독립 분석

초기 설계 저장 후 HTTP/API, DB/일관성, 권한 관리/복구 관점에서 세 에이전트가 독립 분석했다. 결과와 반영은 아래 표에 통합했다.

### DB·일관성 독립 검토 반영

검토자 `/root/db_risks`. 정적 코드·migration 검토이며 운영 재현·테스트 실행은 없다. 메인이 아래 호출·저장·감사 구현을 다시 열어 근거를 대조했다.

| 발견                                                  | 코드 근거                                                                                                                         | 설계 보완·반례 시험                                                                                       |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| RPC마다 actor 신뢰 계약이 다름(R04·R05)               | seminars.ts:253~~256의 전달 isAdmin, atomic_flows.sql:653~~675의 boolean 분기. 반면 seminar_series.sql:82~86은 저장된 회원을 검사 | RPC가 전달 boolean을 허가 증거로 받지 않게 전환. 회수 전 actor context를 회수 후 재사용하는 시험          |
| 문서 CAS만으로 권한 원자성 불충족(R04·R05)            | data/tables.ts:143~~173, data/store.ts:107~~110은 쓰는 문서 version만 조건으로 사용                                               | grant 확인·대상 쓰기를 공통 DB transaction에 묶는 계약을 구현 전 확정. 검사와 쓰기 사이 회수 barrier 시험 |
| warm instance 권한 잔존(R04·R09)                      | resolve-member.ts:25~~51, cache.ts:196~~198 local hit, :281~285 invalidation 실패 흡수                                            | grant뿐 아니라 회원 상태·로그인 연결·등록까지 일관된 실행 snapshot에 포함. 다른 instance와 캐시 장애 시험 |
| 구배포 직접 DML이 새 RPC gate를 우회(R05·R06)         | data/store.ts:91~110 직접 insert/update, 캐시의 build별 namespace                                                                 | protocol floor는 앱 분기만으로 불충분. DB 직접 DML을 포함한 차단점 확정 전 세부 grant 활성화 금지 제안    |
| 기존 관리자 변경·감사 비원자적(R12)                   | members-admin.ts:169~~190 변경 뒤 audit, data/audit.ts:56~~60 일반 감사 오류 흡수                                                 | 새 권한 변경에 기존 helper 재사용 금지. audit 실패 시 grant/revision rollback, 응답 유실 재시도 시험      |
| 마지막 관리자 보호가 여러 문서로 분산될 위험(R03·R10) | members-admin.ts:169~183의 단일 members CAS와 bootstrap 예외                                                                      | 역할·배정·grant·계정 생명주기 전체가 공유할 유효 관리자 불변식과 serialization 경계 확정                  |

여기서 atomic_flows.sql은 `supabase/migrations/20260928000000_atomic_flows.sql`, seminar_series.sql은 `20261103000100_seminar_series.sql`이다. 경로 축약은 위 표에만 사용한다.

회수와 쓰기의 선형화 기준 제안: 공통 transaction 경계에서 회수가 먼저 직렬화되면 뒤의 쓰기는 거부한다. 쓰기가 먼저 직렬화되어 완료되면 후속 회수가 그 과거 변경을 소급 취소하지 않는다. 단순히 commit 직전 한 번 더 조회하는 것은 검사 후 회수 반례를 막지 못한다. 메일처럼 DB 밖 부작용은 이 기준만으로 보장하지 못하므로 별도 job checkpoint·중단 정책이 필요하다.

구현 승인 전에 닫을 기술 항목: 직접 DML 차단 방식, transaction/lock 순서, 정책 snapshot 의존성, 구배포 차단과 안전한 rollback. 이 항목은 이번 문서의 설계 완료와 별개로 구현 준비의 차단 사항이다.

### HTTP·API 독립 검토 반영

검토자 `/root/http_risks`. 메인은 복합 load·projection·이미지 TTL·파일 redirect·upload 구현을 다시 열어 대조했다. 실제 HTTP·캐시 동작을 재현한 결과는 아니다.

| 경로                       | 현재 근거                                                                                                                                 | 설계 보완과 반례 시험                                                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R07 복합 load              | admin/+page.server.ts:70과 data/admin-queue-views.ts:63~78은 단일 관리자 검사 뒤 신청 개인정보를 함께 반환                                | 하위 데이터셋·필드별 operation 분리. 세미나 담당자의 HTML/data/polling 응답에 신청 개인정보 키가 없어야 함                                                  |
| R04·R07 파일과 파생 캐시   | media/[...key]/+server.ts:22,55의 서명 URL 발급·302, mail/broadcast/send.ts:264,317 preview URL, svelte.config.js:20~23 최적화 TTL 24시간 | 신규 URL 발급·기존 서명 URL 다운로드·최적화 URL 접근을 회수 후 각각 검사. 실제 잔존 시간은 미측정                                                           |
| R01·R07 framework dispatch | hooks.server.ts의 data request·building·API 분기, guards/zone.ts:55 safe methods                                                          | HTML/data/named action/enhanced action/HEAD/OPTIONS/prerender를 같은 operation에 대응. 비공개 정적 산출물과 HEAD 부작용 검사                                |
| R11 CSRF                   | CSRF 비활성 설정 미발견, 설치 Kit production Origin 검사 존재                                                                             | 기존 방어 보존. cookie JSON API Content-Type/CORS/Origin, GET 부작용 금지와 cron/webhook 예외를 명시. cross-origin form/text/plain·null/missing Origin 시험 |
| R02·R04·R07 upload         | api/uploads/presign/+server.ts:33 발급 권한, services/uploads.ts:104~150 key/prefix/metadata 검사                                         | issuer·purpose·대상·소비 상태 연결. A key로 B attach, 다른 대상, 회수 뒤 attach, 재소비 거부 시험                                                           |

회수 계약은 앱 작업, 신규 서명 URL 발급, 기존 bearer URL/파생 캐시 바이트 접근을 구분한다. 즉시 바이트 차단이 필요하면 현재 302 구조를 그대로 두고 충족했다고 판단하지 않는다. 이미 내려받은 사본은 서비스가 회수할 수 없다. 미완료 upload의 직접 storage 저장과 최종 앱 attach도 구분한다.

CSRF 추가 근거: [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html). 에이전트가 공식 지침을 확인했으며 메인의 별도 본문 대조는 미실행이다. 현재 CSRF 방어 부재를 주장하지 않는다.

### 역할 부여·복구 독립 검토 반영

검토자 `/root/delegation_risks`. 메인은 email 로그인 연결·email 수정·bootstrap·관리자 가드 구현을 다시 열어 대조했다. 테스트 소스 열람은 실행 통과 증거와 구분한다.

| 경로                               | 현재 근거                                                                                                                                             | 설계 보완과 반례 시험                                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| R13 로그인 신원 이전, R03·R07 연계 | members-admin.ts:194~~223 email 변경, resolve-member.ts:25~~61 email→회원→isAdmin                                                                     | 일반 개인정보 수정에서 인증 식별자를 분리하는 안 제안. 별도 identity.change와 대상 grant 보호. 개인정보 담당자의 관리자 email 변경 거부 시험 |
| R10 탈퇴 관리자 의미 충돌          | auth-guards.ts:73·zone.ts:195는 isAdmin만 검사, admin/+layout.server.ts:8 C-18 존속. members-admin.ts:173~179는 마지막 관리자 계산에서 withdrawn 제외 | 기존 C-18을 조용히 바꾸지 않음. 실행 자격과 복구 불변식의 관계를 확정하고 탈퇴·회수·취소·삭제 조합 시험                                      |
| R03 간접 위임 승격                 | 제안 모델의 여러 role 합집합과 scope                                                                                                                  | permission ID뿐 아니라 scope·조건·변경 전후 유효 grant 차이 검사. self→any, 역할 복제, 제3자 경유 배정, 자기 위임 상한 확대 시험             |
| R08·R04 bootstrap 재승격           | admin-bootstrap.ts:8~~20과 membership.ts:98~~117, atomic_flows.sql:1000                                                                               | 현재 환경 명단 잔존 시 재등록 재승격 계약을 명시적 전환 항목으로 다룸. 회수·재등록·회원 삭제 뒤 로그인 시험                                  |
| R08 Preview/system                 | hooks.server.ts:128~138의 dev-preview subject와 dev-preview.ts 환경 제한                                                                              | member/bootstrap/preview/system을 구분. Preview admin을 새 authorization.manage에 자동 대응하지 않음. principal별 operation 허용표 시험      |
| R03·R10 문자열 복구 예외           | admin-bootstrap.ts prefix 검사, members-admin.ts:176                                                                                                  | 검증된 subject 종류와 활성 복구 상태로 예외 확인. env-admin-* 모양 문자열만 전달한 일반 호출자의 예외 획득 거부 시험                         |

현재 email 변경은 전체 관리자 경로다. 새 개인정보 담당자 도입 시 가능한 권한 상승 경로이며, 현재 비관리자 악용을 확인한 결과가 아니다. 불변 provider subject 사용도 비교 대상이며 이번 설계에서 채택하지 않았다. 기존 members.roles는 임원 이력이므로 새 권한 role과 ID·저장·명칭을 분리해야 한다.

### 통합 결과와 구현 승인 조건

초기 R01~R12에 로그인 신원 이전 R13을 추가했다. 중복 발견은 기존 ID에 통합했다. 전수 취약점 감사나 운영 안전성 보증이 아니다.

구현 전 확정할 항목은 인증 식별자 변경 경계, scope/조건을 포함한 위임 상한, 실제 유효 관리자 정의, DB 권한/대상/쓰기 transaction, 직접 DML을 포함한 구버전 차단, 파일·파생 캐시 회수 범위와 진행 중 외부 부작용 처리다. 아직 미결인 기술안을 구현 가능한 확정 계약으로 취급하지 않는다.

### 저장·검증 상태

공간 부족으로 중단했던 저장을 사용자 재개 요청에 따라 복구했다. 이 저장소 문서가 통합 설계의 정본이다. KB의 출처·개념 페이지는 별도 등록했다. 초기 공개 조사 raw는 후속 사용자 리뷰 승인으로 processed로 이동했다(D-000265). 최초 KB 산문 검사 경고는 수정 후 0건이었으며 독립 검토자는 S2·S5·S6·S7 원문과 요약을 대조해 내용상 등록 차단 사항을 찾지 못했다. 저장·링크 검증 기록 경로는 `.tmp/authorization-kb-20261111/completion.txt`다. 실제 코드 실행·운영 보안 시험 결과는 아니다.

최종 독립 재검토: DB 검토자는 통합본에 기존 핵심 발견이 반영됐고 모순이 없음을 확인했다. revision 검사와 transaction 경계의 직접 연결 권고를 본문에 반영했다. 실제 코드의 안전성 승인이나 실행 시험 결과는 아니다.

## 추가 구현 검토 기록 · 2026-11-11

현재 구현을 대상으로 한 두 세트 독립 검토와 재현 결과는 [권한 구현 빈틈 검토](../code-audit/authorization-20261111.md)가 정본이다. 신규 중앙화 구현은 아직 없다. 초기 공개 조사 KB는 사용자 승인으로 processed 상태이며(D-000265), 이번 구현 반례의 새 KB 묶음은 pending_review다. 기존 설계 제안을 확정 구현으로 해석하지 않는다.

## 구현 검토 대응을 위한 보완 계약 · 2026-11-11

[대응 구현 계획](../plans/2026-11-11-authorization-remediation.md)이 F1~F6 및 출력 경계의 task·파일 책임·시험·전환 순서 정본이다. 아래 정책은 사용자 답변으로 확정한 동작이다. 이후 D-000274로 승인된 로컬 보강 구현·검증 결과와 운영 미적용 범위는 대응 계획의 최종 검증 절을 따른다. 위 독립 분석의 기존 C-18 관측은 과거 구현의 사실로 보존한다.

- D-000266: 취소된 스터디 사진은 관리자만 접근한다. 취소 후 신규 공개 URL 발급을 차단하고 기존 URL·파생 캐시의 만료 한계는 명시한다.
- D-000267: 탈퇴 시 관리자 권한도 회수한다. 기존 C-18의 탈퇴 후 권한 존속 예외를 대체한다.
- D-000270: 마지막 관리자는 다른 관리자를 지정하기 전까지 탈퇴할 수 없다. 권한 회수·탈퇴·마지막 관리자 판정은 같은 transaction에 둔다.
- D-000271: 탈퇴 취소는 일반 회원 상태만 복원한다. 관리자 권한은 자동 복원하지 않고 다른 관리자의 명시적 재부여를 요구한다.
- D-000268: 일반 출석 응답은 다른 신청자 ID 목록을 제외한다. 기존 발표자·관리자 명단 기능은 별도 권한 경로에서 유지한다.
- D-000269: 미등록 비동문의 본인 dashboard 열람은 유지하며 참여·수정 쓰기는 기존 capability 정책대로 차단한다.

F1~F4 대응은 cache 선행 확인만으로 끝내지 않고 actor·로그인 연결·대상 상태·쓰기를 같은 최신 transaction 경계에서 판정한다. 역할별 grant UI가 생기기 전에도 이 집행 경계를 먼저 보강한다. 종료 스터디의 기존 출석 정정 허용과 관리자 기록 정정 예외를 새로 제한하지 않는다.

D-000272에 따라 기존 회원 재등록 시 환경 명단에 따른 자동 관리자 승격을 제거한다. 최초 관리자 설정·복구는 별도 유지·검증하며 현재 유효한 관리자를 재등록만으로 강등하지 않는다. 기존 전체 중앙화의 role/grant 정책·물리 저장 구조·구배포 차단 메커니즘까지 이번 답변으로 확정된 것은 아니다.

D-000273: 기존 구현 보강에서는 setAdmin의 관리자 권한 부여·회수와 감사 기록을 동일 transaction으로 원자화한다. 일반 지위·임원 이력·개인정보 편집의 기존 감사 정책은 유지한다. 신규 중앙화 grant 저장의 원자성 제안과 기존 편집 전체의 정책 변경을 혼동하지 않는다.
