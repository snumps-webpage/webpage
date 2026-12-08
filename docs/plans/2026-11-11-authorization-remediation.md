# 권한 검토 대응 구현 계획

상태: D-000274의 로컬 구현·검증 완료. 운영 DB migration·key 변경·배포는 실행하지 않는다. D-000275에 따라 구배포 credential 폐쇄 절차를 준비한다.

목표: [구현 검토 F1~F6](../code-audit/authorization-20261111.md)와 출력 경계를 대응하고, 기존 중앙화 설계가 실제 쓰기 경계의 누락을 반복하지 않게 한다.

Spec: [중앙화 설계](../specs/2026-11-11-authorization-centralization-design.md). 이 계획은 기존 isAdmin/capability 구현의 보안 보강 단계다. 역할 catalog·grant 편집 UI·회칙 편집 기능은 별도 후속 구현이며 이 계획의 완료 조건에 포함하지 않는다.

## 확정 정책과 결정 대기

| 항목                           | 상태·근거                                                                        | 계획 영향                                         |
| ------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------- |
| 취소 스터디 사진               | D-000266: 신규 공개 URL 발급 차단, 관리자만 접근                                 | T5. 기존 서명 URL·파생 캐시는 현재 만료 한계 유지 |
| 탈퇴 관리자                    | D-000267: 탈퇴 시 관리자 권한도 회수, 기존 C-18 예외 대체                        | T2. 기존 withdrawn+isAdmin 행의 전환 조사 포함    |
| 출석 응답                      | D-000268: 일반 출석 응답에서 다른 신청자 목록 제외, 발표자·관리자 전용 기능 유지 | T6. 명시적 응답 projection                        |
| 마지막 관리자 탈퇴             | D-000270: 다른 관리자를 지정하기 전까지 거부                                     | T2·기존 자료 전환의 잔여 관리자 조건              |
| 탈퇴 취소 시 관리자 복구       | D-000271: 자동 복구 금지, 다른 관리자가 명시적 재부여                            | T2 cancel flow는 isAdmin=false 유지               |
| 미등록 비동문 본인 dashboard   | D-000269: 본인 열람 유지, 쓰기는 기존대로 차단                                   | T6 root load의 열람 조건                          |
| bootstrap 명단과 재가입 재승격 | D-000272: 기존 회원 재등록 자동 승격 제거, 최초 설정·복구 별도 유지              | T2 승인 flow·복구 예외                            |
| 권한 변경의 감사 원자성        | D-000273: setAdmin만 변경·감사 원자화, 일반 편집은 기존 유지                     | T1 감사 실패 계약                                 |

사진·탈퇴·복원·dashboard·재등록·감사 정책의 답변을 모두 확보했다. 추가로 발견되는 운영 선택은 구현 전에 별도 질문하고, 기술 수단의 구체 검증은 각 task에서 수행한다. 역할별 권한 배정 등 중앙화 전체 설계의 다른 미결 사항은 이 보안 보강에 끼워 확정하지 않는다.

## 전역 계약

- UI·route guard는 조기 거부와 표시를 담당한다. 최종 권한·대상 상태와 쓰기는 동일한 최신 DB transaction에서 판정한다.
- client body의 actorId/isAdmin/권한 목록을 신뢰하지 않는다. 인증 세션에서 얻은 서버 ActorContext를 필수 인자로 내부 경계에 전달한다. actor 인자가 없으면 기존 허용으로 fallback하지 않는다.
- member actor의 canonical ID·현재 로그인 연결·현재 회원 상태를 확인한다. 로그인 연결을 바꾼 뒤 이전 계정이 cached private-info로 계속 행동하지 못하도록 한다.
- 서버의 정규화 세션 이메일 digest와 DB private-info의 동일 digest를 transaction 안에서 비교하는 안을 기본 구현 제안으로 둔다. 기존 bootstrap 승인 flow의 SHA-256 수단을 활용할 수 있어 새 의존성은 필요하지 않다. 실제 이메일이나 토큰을 RPC/audit에 새로 기록하지 않는다. 이 값은 신뢰된 서버가 구성하며 DB가 서비스 키 보유 서버 자체의 사칭을 막는다는 주장은 하지 않는다.
- 공통 lock 순서는 기존 app_lock의 정렬 규칙을 따른다. 권한·대상에 필요한 모든 문서를 처음부터 같은 lock 집합에 포함한다. 빈 문서·신규 DB에서 lock 대상 행이 없을 때의 생성/직렬화 동작도 시험한다.
- 회원 참여 작업은 같은 transaction에서 이번 학기 등록·탈퇴·조직자 현재/legacy 매핑을 검사한다. 탈퇴 취소 등 본인 관리 operation의 예외는 별도 계약으로 구분한다.
- 401/403/404·AppError·action failure 형식은 기존 외부 계약을 유지한다. 권한 부족은 거부, 대상 상태 충돌은 CONFLICT, 저장소 장애는 SERVICE_UNAVAILABLE로 구분한다. 내부 함수의 필수 actor 인자 전환은 모든 호출자를 같은 묶음에서 바꾼다.
- 기존 withdrawal 감사 원자성은 유지한다. D-000273에 따라 setAdmin의 변경·감사는 동일 transaction으로 커밋하고 감사 실패 시 권한 변경도 반영하지 않는다. 지위·임원 이력·일반 개인정보 편집의 감사 실패 정책을 이번 답변 없이 확대 변경하지 않는다.
- DB secret/RPC 실행권은 서버 경계로 제한한다. 일반 anon/authenticated 직접 호출과 무제한 raw CAS로 민감 쓰기를 우회하지 못하는 전환 검증을 수행한다.

## 책임과 대상 파일

| 책임                               | 기존 파일/추가 제안                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| 세션 → 실행 actor, fresh 권한 해석 | auth-guards.ts, guards/resolve-member.ts, core의 작은 actor 계약 모듈                     |
| 멤버 관리자 변경과 감사            | services/members-admin.ts, data/flows.ts 및 신규 migration                                |
| 탈퇴·취소·재가입·bootstrap         | services/withdrawal.ts, membership.ts, core/admin-bootstrap.ts, 관련 SQL flow             |
| 조직자 쓰기·인계·출석              | services/studies.ts, records-admin.ts, studies-admin.ts 및 관련 SQL flow                  |
| HTTP 호출자의 actor 연결           | admin members, member study/manage/attendance, admin study 목록/상세, public root actions |
| 사진 공개 가능성                   | services/asset-owners.ts, asset-access.ts, public/archive의 기존 필터                     |
| 출석·dashboard 응답                | member events/[id]/[type]/+page.server.ts, public root load                               |
| 단위·flow·HTTP 회귀                | 각 기존 테스트 위치, 격리 다중 instance/transaction 반례 테스트                           |

기존 migrations는 수정하지 않고 새 migration을 추가한다. 실행 계획 확정 뒤 각 slice의 실제 변경 파일을 다시 대조한다. 문서에 적힌 함수를 새로 만든다고 해서 구현 완료로 취급하지 않는다.

## 의존성과 검토 묶음

T0 → T1 → T2 → T3 → T4 → T7 순서로 검토한다. T5·T6는 정책 확정 후 T3/T4와 독립 수행 가능하다. 공유 actor/SQL helper의 변경은 동시에 쓰지 않는다. 각 묶음은 관련 route·서비스·DB·시험을 함께 끝내며 DB 전부를 만든 뒤 route만 나중에 연결하지 않는다.

### T0 · 반례를 거부 조건과 성공 조건으로 전환

1. 기존 `.tmp/review-authorization-20261111/` 관측 시험을 읽고 실제 서비스·PGlite 반례를 기존 테스트 위치로 옮긴다. 함수 본체를 추출한 fixture만으로 최종 HTTP 회귀를 대체하지 않는다.
2. 기대값을 수정 후 안전 동작으로 바꿔 현재 코드에서 실패를 먼저 확인한다. 현재 관측 pass를 그대로 보안 회귀 pass로 재사용하지 않는다.
3. caller→guard→service→RPC/raw write 전체 inventory를 만든다. 관리자 재부여, 참가자 승인/제거, 스터디 상태, 인계 제안/취소/수락, 회차 생성/정정/취소, 출석 저장, 두 admin 스터디 화면, root 인계 action을 포함한다.
4. 선행 조회와 실제 commit 사이를 barrier로 제어한다. 시간 기반 sleep에 의존하지 않고 회수/인계/취소가 먼저 commit한 경우를 결정적으로 만든다.

완료 기준: 승인된 행위·대상 표에서 만든 negative/positive oracle, 현재 실패 출력, 모든 호출자의 actor 요구 대응표. 운영 데이터는 사용하지 않는다.

### T1 · F1: 권한 회수와 관리자 재부여 경계

1. 실행용 resolveMember 경로는 members·private-info·registrations의 기존 표시 cache를 최종 허가 증거로 쓰지 않는다. cacheShield의 HTTP no-store가 데이터 cache의 최신성을 보장한다는 API-SPEC 문구도 정정한다.
2. setAdmin 경로를 members/private-info와 권한 증거를 함께 잠그는 전용 flow로 옮긴다. actor가 현재도 관리자인지와 세션 로그인 연결이 해당 회원인지 확인하고 target 수정·잔여 관리자 검사·setAdmin audit를 D-000273에 따라 같은 transaction에서 수행한다.
3. 자기 회수 금지 등 기존 명시 계약은 유지한다. 자기 true 부여는 현재 actor가 false이면 FORBIDDEN이다. target을 바꿔 협력 계정에 부여하는 변형도 같은 검사로 거부한다.
4. bootstrap actor는 prefix 문자열만으로 인정하지 않는다. 서버가 검증한 별도 subject 종류와 활성 bootstrap 계약을 사용한다. Preview principal을 운영 권한 관리자에 자동 대응하지 않는다.
5. 지위·역할 이력·개인정보 편집의 현재 권한 검사와 쓰기 호출 inventory를 점검한다. 이 점검이 일반 편집의 감사 실패 정책 변경을 뜻하지 않는다. 로그인 이메일 변경은 같은 private-info lock과 actor binding 계약에 연결한다. 전체 RBAC 신규 기능으로 범위를 넓히지 않는다.

시험: 두 cache instance warm→원격 회수 commit→신규 자기/타인 grant 거부, guard 통과 후 회수→commit 거부, 최신 관리자 정상 grant 성공, private-info 이메일 재연결 뒤 옛 로그인 거부, DB 또는 setAdmin audit 저장 장애 시 권한 변경·감사 모두 반영되지 않음. remote commit fixture와 실제 두 app instance HTTP를 구분해 기록한다.

### T2 · F6: 탈퇴와 관리자 권한 회수를 원자화

1. requestWithdrawal의 삼중 확인·활성 스터디 조직자 거부를 유지하면서 status 변경·관리자 회수·감사 기록을 같은 flow에 둔다. D-000267에 따라 withdrawn+isAdmin 조합이 새로 생성되지 않게 한다.
2. admin zone·API helper·DB actor helper·실행용 resolver·Preview와 실회원 구분에 동일한 관리자 실행 자격을 적용한다. 단순히 isAdmin만 보는 우회 경로를 닫는다.
3. D-000270에 따라 마지막 관리자는 탈퇴를 거부하고, D-000271에 따라 탈퇴 취소는 회원 상태만 복원하며 isAdmin=false를 유지한다. 같은 members lock 안에서 동시 권한 회수·탈퇴를 판정한다. bootstrap 문자열이나 복구 가능성 추정으로 보호를 면제하지 않는다.
4. 기존 withdrawn+isAdmin 자료를 read-only preflight로 열거한다. 새 정책에 맞는 정리안과 남을 유효 관리자 수를 보여 준다. 유효 관리자가 사라지는 초기 상태라면 임의 계정을 승격하지 않고 복구 담당자를 확정할 때까지 적용을 중단한다.
5. C-18을 설명하는 layout 주석·명세·기존 테스트를 새 결정으로 갱신한다. 과거 검토 보고는 당시 관측으로 보존하고 새 결정·구현 결과를 별도 연결한다.
6. D-000272에 따라 기존 회원의 재등록 승인에서 adminEmailHashes 재스탬프를 제거한다. 현재 isAdmin=true인 정상 관리자의 권한은 재등록 자체로 강등하지 않고, 이미 회수된 false를 자동 true로 바꾸지 않는다. 최초 회원 생성/복구 경로는 구분해 유지·검증한다. 회원 행 삭제를 재등록과 혼동해 자동 복구를 보장하지 않는다.

시험: 관리자 탈퇴 즉시 새 admin page/API/write 거부, stale context도 DB 쓰기 거부, 취소/재가입의 선택된 복원 정책, 두 관리자 동시 탈퇴·서로 회수, 정상 일반회원 탈퇴·취소, 기존 데이터 전환과 마지막 관리자 보호.

### T3 · F2/F3: 조직자·인계 권한을 스터디 쓰기와 결합

1. 참가자 승인/제거, 상태 전환, 인계 제안/취소, 회차 생성/정정/취소 서비스에 필수 actor를 전달한다. 조직자의 현재 ID와 연결된 legacy ID는 DB의 최신 회원 자료로 해석한다.
2. guard용 study 객체는 표시·조기 거부에만 사용한다. mutation flow는 최신 studies/members/private-info/registrations를 잠근 뒤 actor의 참여·조직자 자격을 판정한다.
3. 수락 flow는 actor=현재 pendingTransfer 대상, 대상 회원 비탈퇴, 필요한 참여 자격, study open 상태를 같은 transaction에서 확인한다. 탈퇴 flow와 반대 순서로 실행해도 withdrawn sole organizer가 남지 않게 한다.
4. 관리자 setOrganizer·직접 스터디 생성·신청 승인 등 조직자 지정 경로도 같은 대상 자격 규칙으로 묶는다. D-000044·054의 종료/취소 스터디 기록 정정 예외와 D-000251의 관리자 회차 예외는 보존한다.
5. root acceptTransfer, member study 목록, manage, attendance, admin study 목록·상세를 빠짐없이 전환한다. 예전 actor 없는 helper를 우회 경로로 남기지 않는다.

시험: 인계 완료 뒤 옛 조직자의 취소·제명·회차 생성/정정/취소·인계 제안 거부, outsider 거부, 정상 조직자 성공, legacy 연결 조직자 성공, 탈퇴/인계 양방향 commit 순서와 admin candidate-check 경쟁, 종료 스터디의 승인된 관리자 정정 성공. 둘 중 먼저 직렬화된 정상 operation만 성공하고 후행 operation이 상태를 재판정한다.

### T4 · F4: 회차 출석 쓰기를 상태·명부와 원자화

1. saveStudyAttendance를 actor와 study/event ID 기반 flow로 바꾼다. activities/events/studies/members 및 actor 판정 의존성을 동일한 정렬 lock 집합에 둔다.
2. 최신 조직자, 회차 소속, 회차 비취소, 최신 participant 명부를 확인한다. 기존 API-SPEC §6의 출석 정정 예외를 보존해 종료·취소된 스터디라는 이유만으로 출석 저장을 새로 차단하지 않는다. 스터디 상태와 개별 회차 취소 상태는 다른 조건이다. 기존 recorded/legacy attendee 보존 규칙은 유지한다.
3. 현재 mergeAttendees의 의미를 SQL flow에 옮길 때 같은 허용표·fixture로 parity를 검증한다. 참가자 목록을 client가 보낸 값이나 stale study 객체에서 가져오지 않는다.
4. 관리자 출석 정정의 기존 예외는 별도 operation으로 유지하되 actor 현재 권한은 같은 transaction에서 검사한다.

시험: 취소가 먼저 commit하면 stale event의 저장 거부·activity 불변, 출석이 먼저 commit하면 후행 취소의 선택된 상태 보존, 인계·참가자 변경과 동시 저장, 다른 study event ID 거부, study=finished 또는 cancelled, event≠cancelled, 현재 조직자의 출석 정정 성공을 각각 positive oracle로 둔다. 같은 두 study 상태에서도 event=cancelled이면 거부해야 한다. 관리자 기록 정정·출석 덮어쓰기의 승인된 예외와 정상·legacy 기록 보존도 별도 시험한다. 기존 메인 F4 반례가 실패→수정 후 거부 성공으로 바뀌어야 한다.

### T5 · F5: 취소 사진의 신규 공개 발급 차단

1. D-000266을 적용해 cancelled study 사진은 admin으로 분류하고 공개 archive와 동일한 predicate를 사용한다. 숨김 목록만 바꾸는 수정으로 끝내지 않는다.
2. 공용 owners의 cleanup·백업·공유 키 처리 의미를 확인한다. 여러 owner가 같은 키를 가리키면 기존 가장 엄격한 접근 규칙을 보존한다.
3. 신규 URL 발급 권한 판정에 stale studies가 쓰이지 않게 한다. 취소 성공 후 신규 익명 /media 요청은 최신 상태를 판정한다. ASSETS_ACCESS migration 우회 설정도 배포 전 확인한다.
4. 기존 signed URL·이미지 optimizer cache는 D-000266에서 설명한 현재 만료 한계를 유지한다. 즉시 byte 차단이나 이미 다운로드한 사본 회수를 완료 조건으로 주장하지 않는다.

시험: 공개 스터디 익명 성공→취소 commit→신규 익명 발급 거부, 관리자 성공, wrong/owner 없는 key 거부, 공유 key·신청포스터 예외 회귀, 오래된 local cache 조건. 실제 bucket 시험은 별도 승인된 테스트 자료로 수행한다.

### T6 · 출력 projection과 root 열람 정책

1. D-000268에 따라 출석 load의 Event spread를 없애고 실제 소비하는 화면 필드와 form 계약을 명시적으로 allowlist한다. applicantIds·불필요한 운영 필드는 응답에서 제외한다.
2. 기존 발표자·관리자 전용 신청자 명단은 원래 권한 경로를 유지한다. 일반 출석 URL을 그 명단의 우회 경로로 쓰지 못하게 한다.
3. D-000269에 따라 root dashboard의 미등록 비동문 본인 열람을 유지한다. 쓰기 capability·탈퇴 pending redirect·동문 기존 권한은 별도 보존한다.

시험: 실제 load·SSR HTML·SvelteKit data response에서 일반 출석자의 타인 신청 목록 부재, 발표자 관리화면 정상, wrong attendance code 거부, root 선택 정책과 profile/participation 쓰기 거부 확인.

### T7 · 통합 검증과 배포 준비

1. 각 slice마다 단위·PGlite transaction·실제 production-mode 로컬 HTTP를 검증한다. 반환된 권한 결과를 정답으로 복제하지 말고 승인된 역할·대상·상태 표로 비교한다.
2. 두 app instance와 동일 test DB에서 cache warm/원격 commit/후행 요청을 시험한다. Redis 유무·invalidation 실패를 구분하고 실제 DB lock 순서를 확인한다. PGlite 모사만으로 분산 검증 완료라 하지 않는다.
3. auth/zone·탈퇴·신청 승인·스터디·출석·asset 기존 회귀와 check/lint/build를 실행한다. 이전 전체 테스트 오실행의 UI 두 실패도 재검증해 환경 문제인지 실제 회귀인지 분류한다.
4. 새 RPC의 anon/authenticated EXECUTE 제한, service_role 경계, DB helper scope를 확인한다. 기존 actor 없는 SQL/직접 DML이 구버전 route에서 계속 작동하면 보안 완료로 간주하지 않는다.
5. rollout 계획은 구배포 접근 차단과 generic raw DML 우회 차단점을 구체화한 뒤 확정한다. RPC에만 protocol floor를 넣고 old direct UPDATE를 남기는 방식은 금지한다. deploy drain만으로 과거 deployment URL·credential 사용이 끝났다고 가정하지 않는다. DB DML 제한/역할 분리 또는 구배포 credential·접근 폐쇄 방식의 실제 가능성을 preflight에서 비교하고 정한다.
6. DB migration 순서·기존 데이터 전환·새 코드 활성화·구배포 차단을 한 절차로 검토한다. rollback도 회수된 actor를 재허용하지 않아야 한다. 구현 완료 보고와 운영 migration/배포 승인은 별도다.

완료 기준: F1~F4의 이번 보강 대상 operation이 실제 요청 경로에서 거부되고 승인된 정상 경로가 작동, F5/F6·출력 정책 회귀 충족, 해당 operation의 actor 누락 거부와 실패 시 데이터·감사 정합성 확인. 운영 backup/dry-run·구배포 차단·rollback의 확인 항목과 중단 조건은 준비하되 실제 운영 적용·차단 성공은 별도 승인 뒤 검증한다.

## 중앙화 설계로 이어갈 조건

이번 보강의 ActorContext·자원 근처 집행·transaction helper를 이후 authorize(subject, operation, resource, context)의 집행 경계로 재사용한다. 전체 중앙화는 별도 role/grant 정책과 저장 구조 확정 뒤 진행한다. 보강 단계가 끝났다는 이유로 권한 on/off UI나 모든 관리자 기능의 세분화가 구현됐다고 보고하지 않는다.

## 계획 독립 검토 반영

회차 정정 updateSession/flow_update_study_session도 필수 actor 전환·기존 조직자 회수 회귀에 포함했다. 종료·취소 study의 출석 정정과 cancelled event의 거부를 구분한 positive/negative oracle을 추가했다. 감사 정책 확대를 자동 승인으로 해석한 부분은 범위를 분리하고 질문했다. D-000273 답변에 따라 setAdmin만 원자 감사로 확정했다.

독립 재검토는 위 세 지적의 해소와 D-000272의 문서 일치를 확인했고 추가 막음을 찾지 못했다. 이후 감사 질문에 대한 D-000273을 선택분기에 대입해 메인이 계획/spec 일치를 확인했다. 구현 검증 완료나 운영 배포 승인을 뜻하지 않는다.

## 구현 결과와 rollout 준비

현재 actor 계약은 인증된 세션 이메일의 SHA-256 digest와 canonical member ID를 전달한다. `app_require_actor`는
잠근 private-info·members·registrations로 로그인 연결과 실행 자격을 다시 판정한다. setAdmin·로그인 이메일 변경·탈퇴,
스터디 운영·인계·회차·출석 및 관리자 조직자 지정에 적용한다. 로그인 이메일 편집도 권한 회수와 직렬화하지 않으면
다른 관리자의 로그인 연결을 바꿔 새 경계를 우회할 수 있어 독립 검토 후 같은 transaction으로 옮겼다.

closed study의 withdrawn/legacy organizer 정정 뒤 재개하는 경로도 독립 검토에서 확인했다. 재개는 현재 관리자와
비탈퇴 운영 회원 organizer를 transaction에서 검사하며, closed 상태의 기존 기록 정정 예외는 유지한다.

### 운영 적용 전 중단 조건과 순서

D-000275는 아래 절차의 준비 승인이다. 실제 key 생성·폐기·운영 변경 승인은 포함하지 않는다.

운영 승인자는 사용자다. 적용 시점의 담당자·쓰기 중단창·구 credential 목록·복구 버전은 운영 preflight 후 사용자 확인을
받아야 한다. 아래는 준비된 점검 순서이며 이 정보가 없는 상태에서 실행 가능한 최종 배포 runbook으로 취급하지 않는다.
유효 관리자는 `isAdmin=true`인 비탈퇴 회원, 부적격 organizer는 비탈퇴 운영 회원의 현재 ID 또는 연결 legacy ID로
해석되지 않는 ID와 빈 organizer 명단이다. preflight 결과는 모든 오류가 0이고 유효 관리자가 1명 이상인 경우에만 진행한다.

1. 대상 DB 백업을 확보하고 [read-only preflight](../../scripts/ops/authorization-preflight.sql)를 실행한다.
   유효 관리자 수가 0이거나 open study의 부적격 organizer가 있으면 자동 승격·자동 인계를 하지 않고 담당자 결정을 받는다.
   기존 withdrawn+isAdmin 행은 정리 대상 ID와 잔여 관리자 수를 검토한 뒤 별도 승인된 transaction에서 false로 정리한다.
2. 구배포·preview·cron·운영 스크립트가 쓰는 credential의 **식별자와 사용처**를 목록화한다. secret 값은 보고서·로그에 남기지 않는다.
   새 배포 전용 secret key를 발급하고 새 버전의 환경에만 배정한다. 구버전에 새 key를 배정하면 폐쇄 효과가 없다.
3. 신규 migration `20261111000000`, `20261111000100`, `20261111000200`을 순서대로 적용하고 새 버전을 검증한다.
   actor 없는 구버전 요청은 일부 새 flow에서 거부될 수 있으므로 전환 중 쓰기 중단 시간을 운영자가 확정한다.
4. 트래픽 전환과 함께 구배포가 가진 secret key를 폐기한다. 새 key 생성만으로 legacy anon/service_role key가
   폐기되지 않으므로 legacy key의 활성 여부를 별도로 확인하고 구버전이 쓸 수 없도록 비활성화한다.
   Supabase 공식 문서의 [API keys](https://supabase.com/docs/guides/getting-started/api-keys)와
   [key 폐기 절차](https://supabase.com/docs/guides/security/rotate-leaked-api-keys)를 따른다.
5. 과거 deployment URL·preview·cron에서 구 key의 SELECT/RPC/직접 PATCH가 모두 실패하는지 확인한다.
   새 배포는 정상 읽기·쓰기·Storage·backup이 되는지 확인한다. deployment drain만으로 완료 판정하지 않는다.
6. `ASSETS_ACCESS`가 공개 우회 모드가 아닌지, assets bucket이 private인지, RPC가 anon/authenticated에는 거부되고
   service_role에만 허용되는지 확인한다. 이미 발급한 signed URL과 optimizer cache는 기존 만료 한계가 남는다.
7. rollback은 새 key와 권한 검사가 유지되는 수정 버전으로 진행한다. 구 key를 다시 살리거나 보강 전 코드를 복구하지 않는다.
   새 key를 가진 이전 버전의 직접 DML을 허용하는 rollback은 권한 회수 보장을 깨므로 금지한다.

### 보강 범위 밖의 기존 쓰기 inventory

`members-admin`의 일반 지위·이력·동문 변경, `records-admin`의 study 삭제·참가자 일괄 정정·사진 등은 기존
route guard와 서비스 credential 경계를 유지한다. 이 경로 전체가 새 transaction actor 검증을 갖췄다고 주장하지 않는다.
현재 승인된 F1~F6 보강과 전체 role/grant 중앙화는 구분하며, 구버전 direct DML은 위 credential 폐쇄가 실제 확인되기 전까지
차단 완료로 판정하지 않는다. 신뢰된 service credential 자체를 가진 서버의 사칭을 이 actor 계약이 막지는 못한다.

### 최종 로컬 검증 · 2026-11-11

| 검증             | 결과·근거                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 전체 회귀        | 195 files / 1,995 tests 통과, live 환경 전용 1 file / 2 tests 기존 skip. `node node_modules/vitest/vitest.mjs run --maxWorkers=2`, `.tmp/authorization-implementation/all-tests-clean.log`                                                       |
| 정적 검사        | svelte-check 1,518 files, 오류·경고 0. Prettier·ESLint 오류 0. `.tmp/authorization-implementation/{check,prettier,eslint}-final.log`                                                                                                             |
| production build | 비밀값 없는 격리 복사본에서 Vite build·Vercel adapter 성공. `.tmp/authorization-prod/build-final.log`                                                                                                                                            |
| 실제 HTTP        | dev/PGlite 24개, production 두 instance·동일 PostgreSQL/PostgREST 14개 assertion 통과. SSR·data·action 및 재개 거부 포함. `.tmp/authorization-http/results.json`, `.tmp/authorization-prod/results.json`                                         |
| 실제 PostgreSQL  | 두 connection의 lock 대기를 barrier로 관측한 회수·탈퇴·인계 4개 시나리오 통과. 최종 preflight에서 13개 RPC의 anon/authenticated 거부·service_role 허용. `.tmp/authorization-implementation/postgres-authority-review.log`, `preflight-local.log` |
| 독립 검토        | 묶음 검토의 로그인 이메일 변경·closed study 재개 지적 수정 및 재검토 통과. 최종 통합 검토 Ready, 운영 적용은 판정 범위 밖                                                                                                                        |
| KB               | 추가 반례·공개 key 문서·검증 한계를 새 raw/source와 기존 concept에 append. 새 묶음 pending_review. wiki 구조 검사 findings 0                                                                                                                     |

전체 회귀의 기존 live skip은 외부 서비스에 연결하는 시험이며 이번 합성 로컬 검증에서 활성화하지 않았다.
production 다중 instance 검증은 Redis 미설정 조건이다. Redis 연결 상태별 장애 주입과 실제 운영 credential 폐쇄,
Storage byte 전달·optimizer cache 만료·운영 backup 복원은 검증하지 않았다. 일반 actorless 편집 경로의 한계는 앞 inventory와 같다.
배포 스크립트의 flow 수를 31로 맞추고 구 backfill 뒤에 신규 authorization migration을 다시 적용하도록 연결해
이미 보강한 SQL 함수가 이전 정의로 되돌아가지 않게 했다. release SQL은 app/flow 전체의 anon/authenticated EXECUTE도 검사한다.
