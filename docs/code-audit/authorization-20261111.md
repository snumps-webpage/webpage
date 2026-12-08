# 권한 구현 빈틈 검토 · 2026-11-11

판정: Request Changes. 기존 구현에서 권한·데이터 무결성 결함 4건, 공개 기준 불일치 1건, 관리자 정책 충돌 1건을 확인했다. 중앙화 신규 구현을 검토한 결과가 아니다. 검토 시작 당시 실제 구현은 회원 capability와 관리자 isAdmin을 사용하는 기존 구조였다. 이번 작업에서는 수정·배포하지 않았다.

## 검토 구성

같은 관점 세 개를 두 세트로 검토했다. 여섯 에이전트 모두 새 맥락으로 시작했으며 첫 세트의 보고와 기존 중앙화 설계·리뷰 문서를 읽지 않고 코드에서 분석했다. 두 번째 세트의 주요 발견 반환 후 메인과 재현 검증 정보를 교환했다. 서로 다른 agent instance이며 서로 다른 모델을 사용했다는 의미는 아니다.

| 세트 | HTTP/API·출력·파일 | DB·동시성·쓰기 | 계정·생명주기·복구  |
| ---- | ------------------ | -------------- | ------------------- |
| 1    | /root/set1_http    | /root/set1_db  | /root/set1_identity |
| 2    | /root/set2_http    | /root/set2_db  | /root/set2_identity |

세트 1 HTTP는 확정 결함을 찾지 못했다. 세트 2 HTTP는 취소된 사진의 신규 공개 URL 발급을 찾았다. 두 세트 DB·계정 검토는 권한 회수 후 stale 권한 사용과 마지막 관리자 정의 문제를 독립적으로 찾았다. 회차 취소 후 출석 쓰기는 세트 1 DB가 찾아 메인이 추가 재현했다.

## 발견 요약

| ID  | 분류                                                   | 빈틈                                                                    | 확인 수준                                                                   |
| --- | ------------------------------------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| F1  | Critical                                               | 회수된 관리자가 stale 권한으로 자신의 관리자 권한을 영구 복구           | 실제 guard·회원 해석·쓰기 서비스와 PGlite, 별도 두 cache instance 격리 재현 |
| F2  | Required                                               | 인계 후 이전 조직자가 새 조직자의 스터디를 취소하거나 참가자 제거       | 실제 organizer guard·서비스·PGlite 재현                                     |
| F3  | Required                                               | 탈퇴 완료 회원이 열린 스터디의 유일 조직자로 인계됨                     | 실제 제안·탈퇴 SQL flow·수락 서비스와 PGlite 재현                           |
| F4  | Required                                               | 회차 취소 후 stale 이벤트를 이용해 출석 기록 변경                       | 실제 출석 서비스·PGlite 재현                                                |
| F5  | Needs Discussion, 페이지와 동일 공개 정책이면 Required | 취소된 스터디 사진을 익명 사용자가 신규 signed URL로 계속 다운로드 가능 | 현 함수 본체와 의존성 fixture 격리 실행, 실제 bucket 미시험                 |
| F6  | Needs Discussion                                       | 탈퇴 관리자도 유효하다는 C-18과 마지막 관리자 계산이 충돌               | 조건식 대조·실제 서비스/PGlite의 CONFLICT 재현                              |

격리 시험은 잘못된 동작이 발생한다는 기대값으로 작성했다. 시험의 pass는 보안 통과가 아니라 반례 재현 성공이다. 실제 분산 서버·HTTP·Redis·운영 계정·bucket 악용은 시험하지 않았다. 조건 없는 익명 관리자 승격으로 확대해 해석하지 않는다.

## F1 · 권한 회수 뒤 영구 재승격

근거: `src/lib/server/guards/resolve-member.ts:45`, `src/lib/server/auth-guards.ts:54`, `src/lib/server/cache.ts:196`, `src/lib/server/services/members-admin.ts:159`, `src/routes/(admin)/admin/members/[id]/+page.server.ts:171`.

관리자 A의 권한을 B가 회수한 뒤에도 다른 warm instance가 A=true인 local members cache를 보유할 수 있다. A가 그 instance에서 자기 회원의 setAdmin action에 true를 제출하면 cached member context로 관리자 가드를 통과한다. setAdmin은 최신 members 문서를 읽지만 actor의 현재 관리자 여부를 검사하지 않는다. 따라서 최신 DB가 A=false여도 A=true로 다시 커밋한다. TTL 이후에도 새 권한은 유지된다. 협력 계정을 관리자 C로 만드는 변형도 같은 조건에서 성립한다.

전제는 이전에 정당한 관리자였던 로그인 계정, stale local cache를 가진 다른 instance 또는 회수 전에 해석된 진행 중 요청이다. 정상 local TTL 안에서도 발생 가능한 코드 경로다. Redis generation 확인 전에 local hit가 반환되어 shared invalidation만으로 막지 못한다. 실제 배포의 라우팅 빈도와 공격 성공률은 측정하지 않았다.

자기 회수 방지는 false에만 적용하고, 마지막 관리자 보호는 변경 후 관리자 존재만 확인하므로 자기 재부여를 막지 못한다. CAS는 동시 변경 손실을 막을 뿐 actor 권한을 보장하지 않는다.

수정 방향: 관리자 권한 변경과 같은 최신 members transaction/CAS snapshot에서 actor 권한을 검사한다. bootstrap 및 C-18 예외는 기존 승인 정책을 유지하는 명시적 계약이 필요하다. 단순 getTableFresh 선행 호출만 추가하면 검사와 쓰기 사이 경쟁이 남는다.

부수 경로: private-info의 이메일 연결도 같은 cache에 있어 이메일 재연결 뒤 이전 계정이 잠시 옛 회원 신원을 사용하는 경로가 존재한다. 메인은 cache stale 동작을 재현했으며 실제 OAuth·이메일 변경 HTTP의 재현은 하지 않았다. 이 부수 경로를 별도 취약점 건수로 중복 계수하지 않았다.

## F2 · 스터디 인계 뒤 이전 조직자 쓰기

근거: `src/lib/server/auth-guards.ts:297`, `src/lib/server/services/studies.ts:111`, `src/routes/(member)/study/[id]/manage/+page.server.ts:102`.

A가 B에게 조직자 권한을 넘긴 뒤에도 A의 instance에 남은 studies cache로 ensureOrganizer가 통과한다. removeParticipant·setStudyStatus 등의 쓰기는 actorId를 받지 않고 최신 문서의 상태만 검사한다. 최신 organizerIds=[B]를 보존하면서 A가 요구한 참가자 제거·취소를 커밋할 수 있다.

전제는 이번 학기 참여 자격을 유지하는 이전 조직자와 열린 스터디다. 임의 외부 회원의 조직자 획득을 확인한 결과는 아니다. 메인은 guard 통과 뒤 인계를 완료하고 참가자 제거가 커밋되는 실행 순서를 재현했다. 세트 2는 remote commit을 raw store 쓰기로 모사해 cached guard가 실제로 다시 통과하고 취소가 커밋되는 경우를 재현했다.

수정 방향: actor의 현재/legacy ID 관계와 조직자 자격을 스터디 변경과 같은 쓰기 snapshot에서 검사한다. 대상 상태만 최신으로 확인하는 현재 CAS callback은 충분하지 않다.

## F3 · 탈퇴와 인계의 교차 문서 불변식 누락

근거: `src/lib/server/services/studies.ts:332`, `src/lib/server/services/studies.ts:387`, `src/lib/server/services/records-admin.ts:447`, `supabase/migrations/20260928000000_atomic_flows.sql:1347`.

B가 인계 제안을 받은 뒤 탈퇴하면 당시에는 조직자가 아니어서 탈퇴 flow가 정상 완료된다. 그 후 이미 가드를 통과한 수락 요청 또는 stale 회원 context를 가진 instance가 acceptTransfer를 실행하면 pending target만 검사해 B를 유일 조직자로 확정한다. 최신 B.status=withdrawn을 검사하지 않는다.

관리자의 직접 인계도 active candidate 선행 검사와 studies 변경 사이에 B의 탈퇴가 커밋되면 같은 문제가 생긴다. 이 관리자 경로는 B의 stale 회원 capability를 필요로 하지 않는다. 관리자 인계와 탈퇴의 동시 요청 경로는 정적 분석이며 메인의 동적 재현은 탈퇴 SQL flow 이후 수락 서비스 순서다.

withdrawal의 studies share lock은 그 transaction 동안만 유효하다. 이후 별도 studies CAS가 members 상태를 검사하지 않으면 역방향 불변식은 보장되지 않는다. 최신 탈퇴 context를 쓰는 정상 회원 zone은 수락을 막으므로, 서비스 단독 재현을 모든 외부 요청이 통과한다는 뜻으로 해석하지 않는다.

수정 방향: 대상 회원 상태·인계 대상·스터디 변경을 members+studies 공통 transaction에 둔다. 기존 탈퇴 flow와 lock 순서도 맞춘다. 탈퇴 시 대기 제안을 지울지는 별도 운영 선택이다.

## F4 · 취소 완료 회차의 출석 변경

근거: `src/lib/server/services/studies.ts:448`, `src/routes/(member)/study/[id]/attendance/+page.server.ts:30`.

saveStudyAttendance는 cached events에서 cancelled 여부를 확인한 뒤 activities만 CAS로 변경한다. 다른 instance에서 회차 취소가 완료돼도 cached event=active이면 이후 요청이 출석을 바꿀 수 있다. 단일 instance에서도 상태 확인과 activities 변경 사이 취소가 들어오는 경쟁이 남는다.

메인은 active event를 실제 cache에 올리고 remote 취소 commit을 raw store 변경으로 모사했다. 이후 실제 서비스 실행에서 최신 event=cancelled이면서 activity.attendeeIds가 바뀌는 결과를 확인했다. 정상 조직자 권한이 필요한 경로이며 익명 출석 변경을 확인한 것은 아니다.

수정 방향: 조직자·회차 소속·취소 상태·최신 참가자와 출석 변경을 같은 flow의 lock 경계에서 검사한다. cancelled가 terminal이라는 사실만으로 별도 문서의 출석 쓰기를 직렬화할 수는 없다.

## F5 · 공개 기준 불일치: 취소된 스터디 사진 신규 공개 URL 발급

근거: `src/lib/server/services/asset-owners.ts:49`, `src/lib/server/services/asset-access.ts:1`, `src/routes/(public)/media/[...key]/+server.ts:44`, `src/routes/(public)/archive/+layout.server.ts:109`.

공개 아카이브는 취소된 스터디와 그 사진을 제외한다. 반면 listAssetOwners는 모든 study.photos를 상태와 무관하게 public으로 판정한다. 기존 사진 키를 아는 익명 사용자가 /media를 요청하면 관리자 검사 없이 새 signed URL을 계속 받을 수 있다. 기존 서명 URL의 만료 지연이나 최적화 캐시 재사용과 다른 경로다.

전제는 사진을 유지한 cancelled study, 실제 객체 존재, 과거 공개 등으로 알게 된 키다. bucket 존재·배포 URL은 조회하지 않았다. 현 함수 본체를 그대로 실행하고 테이블·서명·인증 의존성만 fixture로 치환한 재현에서 recruiting/cancelled 모두 익명 302, 관리자 검사 호출 없음이 관측됐다.

asset-access의 '페이지와 동일 규칙' 계약과 archive의 필터가 충돌한다. 취소는 목록에서만 숨기고 사진 다운로드는 허용하려는 정책이라면 명시적 예외로 확정해야 한다. 현재 구현을 바꾸지 않고 정책 차이로만 처리할지 사용자 판단이 필요하다.

수정 방향 제안은 페이지와 파일이 같은 공개 가능성 predicate를 사용하도록 하는 것이다. 삭제·취소 후 신규 URL 발급과 이미 발급한 URL/파생 캐시 잔존 시험을 분리한다.

## F6 · 실제 관리자 자격과 마지막 관리자 집계 불일치

근거: `src/routes/(admin)/+layout.server.ts:4`, `src/lib/server/services/members-admin.ts:173`.

C-18은 탈퇴 후에도 관리자 권한이 유지됨을 명시한다. zone·admin helper도 그 관리자를 허용한다. 그러나 setAdmin은 남은 관리자 계산에서 withdrawn을 제외한다. 탈퇴 관리자 A와 활성 관리자 B만 있을 때 A가 B를 회수하면 실제 관리자 A가 남는데도 마지막 관리자라며 CONFLICT가 난다.

메인은 탈퇴 flow 뒤 A.isAdmin=true를 확인하고 B 회수가 거부되는 실제 서비스 반례를 재현했다. 무권한 승격이나 복구 불능으로 단정하지 않는다. A가 탈퇴를 취소하거나 다른 관리자를 먼저 부여하는 대안이 존재한다.

기존 테스트가 withdrawn 제외를 기대하므로 어떤 계약을 정본으로 삼을지 결정해야 한다. 탈퇴 관리자의 접근 자체는 명시적 의도 정책으로 확인해 취약점 목록에서 제외했다. 이번 검토에서 C-18을 변경하지 않았다.

## 판정 보류 경계와 제외한 반례

- 출석 링크 보유 일반 회원에게 load가 Event 전체를 반환해 다른 신청자의 applicantIds까지 직렬화된다. `src/routes/(member)/events/[id]/[type]/+page.server.ts:55`. 실제 본체 fixture에서 노출과 잘못된 코드의 404를 재현했다. 신청자 ID 목록이 일반 링크 수신자에게 비공개여야 한다는 승인 정책은 이 검토에서 확정하지 못했다. 정책에 따라 대상별 출력 누락이 될 수 있다.
- 미등록 비동문도 public root dashboard는 member 존재만으로 조회한다. 쓰기는 capability로 막힌다. 타인 개인정보 유출 증거가 없고 본인 기록 조회 허용일 수 있어 운영 정책 경계로 남겼다.
- bootstrap 환경 명단 잔존 시 재등록 승인으로 관리자 재스탬프, Preview의 키 기반 우회, 탈퇴 취소 기한 없음은 코드가 명시한 기존 계약이다. 새 결함으로 계수하지 않았다.
- API fast path 뒤 admin/capability helper의 lazy resolve가 있어 이를 단순 인증 누락으로 보지 않았다. RLS와 RPC EXECUTE 제한이 있으므로 서버 전달 인자만 바꿔 익명 RPC 승격이 가능하다고 주장하지 않았다.
- non-withdrawal 감사 실패를 무시하는 동작은 기존 명시 계약이다. 감사 필수 수준을 바꾸는 운영 판단과 분리했다.

## 검증 증거와 한계

기록 위치는 `.tmp/review-authorization-20261111/`다.

| 실행                         | 결과                                                    | 증거                                            |
| ---------------------------- | ------------------------------------------------------- | ----------------------------------------------- |
| 기존 권한 관련 Vitest 5파일  | 93 pass                                                 | baseline-tests.log                              |
| 메인 실제 서비스/PGlite 반례 | 5개 관측 기대값 재현                                    | main-probes.test.ts, main-probes-targeted.log   |
| 세트 2 DB 독립 PGlite 반례   | 4개 관측 기대값 재현, 메인 재실행                       | set2-db.test.ts, main-set2-db-recheck.log       |
| HTTP 함수 본체 격리 실행     | 취소 사진 public/302, applicantIds 노출, wrong code 404 | set2-http-repro.mjs, main-http-recheck.log      |
| 실제 cache.ts 두 VM instance | A 회수 후 false, B는 이전 true 반환                     | set2-identity-cache.cjs, main-cache-recheck.log |
| 소스 무변경 검사             | 시작 시 기록한 src/config/migration 507파일 해시 동일   | input-sha256.txt, source-integrity.txt          |

초기 메인 scratch config가 기존 test include를 합쳐 전체 테스트를 잘못 시작했다. 잘못된 전체 실행은 exit 130으로 중단했다. ui-regressions의 `cancelled withdrawal sends no POST`, `validation failures retain uploaded posters` 실패가 출력됐으나 원인은 미분류이며 권한 결함 근거로 사용하지 않았다. 수정한 include와 단일 worker 설정으로 위 반례 파일만 다시 실행했다. 이번 검토는 전체 테스트 통과나 전체 UI 회귀 판정이 아니다.

메인은 보고의 코드 근거를 직접 열고 재현 파일을 읽은 뒤 다시 실행했다. 정적 HTTP 경로와 모사된 remote commit의 조합으로 입증한 범위를 실제 다중 서버 e2e 성공으로 확대하지 않았다. 보호 실패가 확인된 부분만 위 발견에 묶었으며 검토가 무결함을 보증하지 않는다.

## 후속 판단

F1은 권한 회수의 보안 경계를 직접 무너뜨리므로 우선 수정 대상이다. F2~F4는 actor/대상 상태와 쓰기를 묶는 경계가 필요하다. F5 공개 기준과 F6 관리자 자격의 상충, 신청자 명단 공개 범위는 기존 결정을 대조해 확정해야 한다. 이번 요청은 검토이므로 소스 수정·migration·배포를 진행하지 않았다.

최종 문서 독립 검토에서 F5의 확인된 동작과 미확정 공개 정책을 같은 확정 결함으로 집계한 표현을 지적받아, 요약과 분류를 공개 기준 불일치로 정정했다. 검토자 /root/set1_http, 수정 후 산문 검사 수행.
