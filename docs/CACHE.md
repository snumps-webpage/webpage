# Caching Policy

두 가지를 다룬다 — **HTTP 캐시는 전면 금지**, 서버 내부의 **테이블 캐시**만 쓴다.

## 1. HTTP 캐시: 쓰지 않는다

- `hooks.server.ts`의 `cacheShield`가 모든 SSR 응답에 `cache-control: private, no-store`,
  `vercel-cdn-cache-control: no-store`, `cdn-cache-control: no-store`를 붙인다.
- 이유: 2026-09-01 prod 엣지가 쿠키·쿼리·no-store와 무관하게 경로 단위로 SSR 응답을 재생해 개인화
  페이지가 다른 사용자에게 서빙됐다. ISR은 그때 제거됐고(`9035cad`), 프리렌더도 제거됐다(결정 C-17).
- 재도입은 유출 원인이 플랫폼 측에서 규명된 뒤에만 검토한다 (`spec/API-SPEC.md` §1-4).
- 예외: 정적 자산(`/_app/**`)과 `/_vercel/image` 파생본(`minimumCacheTTL` 24시간 — 자산 회수가 늦게 듣는 기간이다).
- 가드의 거부(404/403/500)와 리디렉션(303)은 throw하지 않고 `no-store`를 붙인 응답을 직접 돌려준다. handle에서
  throw하면 Kit의 치명 오류 경로로 나가 `cacheShield`를 건너뛰기 때문이다 (감사 W-23, 해결).

## 2. 테이블 캐시 (`src/lib/server/cache.ts`)

`withCache(key, ttlMs, fetcher, { skipCache?, localTtlMs?, localOnly? })` — 2단 구성.

| 단      | 저장소                               | TTL                                                                       |
| ------- | ------------------------------------ | ------------------------------------------------------------------------- |
| L1 로컬 | 인스턴스 메모리 `Map` (최대 1,000개) | `table_*` 키는 **15초 상한**. 앱이 쓰지 않는 `legacy-*` 두 테이블만 120초 |
| L2 공유 | Redis (`REDIS_URL` 있을 때만)        | 호출자 TTL 그대로 (테이블 300초). `localOnly: true` 키는 Redis 미저장     |

- 쓰는 키는 두 종류뿐: `table_<name>`, `table_attendance-queue_<eventId>`. 파생 캐시는 없다.
- **PII 테이블(`private-info`, `legacy-private-info`, `applications`)은 `localOnly: true`**로 읽어 Redis(L2)에 평문 개인정보가 쓰이지 않는다.
- `mutate`/`mutateQueue`가 쓰기 성공 후 해당 키를 **자동 무효화**한다. SQL 흐름(`callFlow`, `data/flows.ts`)은
  함수가 결과로 알려 준 `touched`(표)·`touchedQueues`(큐)의 키를 병렬 무효화한다. 서비스가 직접 `invalidateCache`를
  부를 일은 없다.
- 무효화는 쓴 인스턴스의 로컬 + Redis(세대 토큰 `gen:` 증가 포함)에만 닿는다 — 다른 인스턴스는 로컬 TTL(15초)만큼
  옛 값을 볼 수 있다. 그래서 로컬 상한이 짧다.
- Redis 백필 전 세대 토큰(`gen:<key>`)을 재확인해, 쓰기 직전 시작한 느린 fetcher가 무효화 뒤에 옛 값을 Redis에
  덮어쓰는 경쟁을 막는다. `skipCache: true`는 L1·L2 모두 최신 값으로 갱신한다.
- 캐시 아래에는 **version 조건부 읽기**가 한 겹 더 있다 (`data/tables.ts`, `versionCache` 최대 200개 상한):
  콜드 스타트에는 `readDoc`을 1회만 호출하고, 이미 캐시된 버전이 있을 때만 `readVersion`으로 바뀐 경우에만
  문서를 다시 내려받아 파싱된 행을 재사용한다. `getTableFresh`도 이 버전 확인을 재사용한다.
- 만료 정리: 읽을 때 만료 확인 + 쓰기 시 5% 확률로 가지치기, 1,000개 초과분은 오래된 것부터 제거.
- Redis 오류는 전부 조용히 무시하고 원본을 읽는다.

## 3. 현재 운영 상태

- **prod에는 `REDIS_URL`이 없다** (2026-09-17 확인) — 메모리 캐시만 쓴다.
- `cacheShield`는 `hooks.server.ts` 파이프라인 최선두에 위치하며 `resolve(event)` 예외도 감싸 500/503 응답까지
  항상 `no-store` 헤더를 보장한다.
