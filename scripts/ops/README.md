# 운영 스크립트 — 무엇이 필요한가

전부 `node scripts/ops/<이름>.mjs`로 바로 돈다. 빌드 단계도, 전역 설치도 없다.
다만 **아무것도 없는 환경에서 전부 도는 것은 아니다** — 무엇을 건드리느냐에 따라
필요한 것이 다르다. 아래가 그 전부다.

의존하는 **바이너리**는 `node`(24.x)와, `ops-render-check`에 한해 크로미움뿐이다.
`supabase` CLI는 쓰지 않는다 — 어떤 스크립트도 호출하지 않는다. 다만 이 기계에서
Supabase 자격증명이 놓인 곳이 CLI라서 실제로는 CLI를 거치게 되는데, 그건 도구
의존이 아니라 **키를 어디에 두었느냐**의 문제다. 「자격증명」 항목에 푸는 법을
적어 두었다.

아래 표에 있는 것들은 **필요한 것이 없으면 한 줄로 말하고 종료한다.** 스택
트레이스나 66줄짜리 실패 표를 뱉지 않는다. 표 밖의 것들은 그렇지 않다 —
맨 아래를 볼 것.

## 요구사항 표

| 스크립트                              | Node만 | `pnpm install` | `.env`/환경변수                                                 | 그 밖에                                  |
| ------------------------------------- | :----: | :------------: | --------------------------------------------------------------- | ---------------------------------------- |
| `lib-env.mjs` (공용)                  |   ✅   |                |                                                                 |                                          |
| `ops-env-names.mjs`                   |   ✅   |                |                                                                 | `.env` 파일                              |
| `ops-notion-inspect.mjs`              |   ✅   |                | `NOTION_API_KEY`+`_DB_*`                                        |                                          |
| `ops-notion-seminar-pages.mjs`        |   ✅   |                | 〃                                                              |                                          |
| `ops-render-check.mjs`                |   ✅   |                |                                                                 | **크로미움**+서버                        |
| `ops-smoke-all.mjs`                   |        |       ○        | Supabase(동적 경로용)                                           | **서버**                                 |
| `ops-backup-db.mjs`                   |        |       ✅       | Supabase                                                        |                                          |
| `ops-add-member.mjs`                  |        |       ✅       | 없음 (`sb.sh login`)                                            | sb.sh·**터미널**                         |
| `release-prod.sh`                     |        |       ✅       | `.env.supabase-token`(`sb.sh login`); `.env.prod-secrets` 선택  | sb.sh·Vercel CLI·git·**터미널**(tmux)    |
| `ops-push-prod.sh`                    |        |                | `.env.supabase-token`·`.env.proddbpass` 선택                    | sb.sh·**터미널**                         |
| `sb.sh`                               |        |                | `.env.supabase-token`(`sb.sh login`으로 저장)                   | Supabase CLI                             |
| `check-deployed.mjs`                  |   ✅   |                | 없음                                                            | git (+`app-key.sh`: bash)                |
| `ops-fix-approval-dates.mjs`          |   ✅   |                | 없음 (`sb.sh login`)                                            | sb.sh·**터미널**                         |
| `ops-notion-backfill-body.mjs`        |   ✅   |                | `NOTION_API_KEY`+`_DB_SEMINARS` (`sb.sh login`)                 | sb.sh·**터미널**                         |
| `ops-notion-backfill-study-links.mjs` |   ✅   |                | `NOTION_API_KEY`+`_DB_STUDIES`+`_DB_ACTIVITIES` (`sb.sh login`) | sb.sh·**터미널**                         |
| `ops-promote-regular.ts`              |        |       ✅       | 없음 (`sb.sh login`)                                            | `npx tsx`·sb.sh·(`--apply`면 **터미널**) |
| `ops-charter-import.ts`               |   ✅   |                | 없음                                                            | (`--verify-git`이면 git)                 |
| `ops-assets-private.mjs`              |        |       ✅       | Supabase                                                        |                                          |
| `ops-repair-seminar-schedules.mjs`    |        |       ✅       | Supabase                                                        |                                          |
| `ops-notion-backfill-seminars.mjs`    |        |       ✅       | Supabase + Notion                                               |                                          |
| `ops-migration-audit.mjs`             |        |       ○        | Notion (+Supabase 선택)                                         |                                          |

○ = 있으면 더 보고, 없으면 그만큼만 보고한다.

## 왜 `pnpm install`이 필요한가

Supabase를 건드리는 것들은 `@supabase/supabase-js`를 쓴다 — 이미 이 프로젝트의
의존성이므로 **리포에서 한 번 `pnpm install`** 하면 끝이다. 전역 설치도, 별도 패키지도
없다. 없으면 "`pnpm install`을 먼저 실행할 것"이라고 말하고 멈춘다.

회원 명부 엑셀은 관리자 화면(`/admin/members` → 명부 엑셀, `/api/admin/members-export`)에서 내려받는다.
2026-12-17에 옛 `ops-export-members.mjs`(prod 비밀 키 필요)를 대신했다 — 엑셀 작성기는 `src/lib/server/export/xlsx.ts`.

## 자격증명

스크립트가 보는 것은 **환경변수 두 개뿐**이다 — `SUPABASE_URL`,
`SUPABASE_SECRET_KEY`. 어디서 왔는지는 묻지 않는다. `supabase` CLI는
**요구사항이 아니다**; 아래 네 가지 중 아무거나로 채우면 된다.

리포 루트 `.env`는 자동으로 읽는다. 하지만 **지금 이 리포의 `.env`에는
`NOTION_*`과 앱 인증 값만 있고 `SUPABASE_*`는 없다.** 그래서 Notion 쪽은 그냥
돌지만 Supabase 쪽은 매번 채워 주어야 한다. 무엇이 들어 있는지는 **값을 보지
않고** 확인할 수 있다:

```bash
node scripts/ops/ops-env-names.mjs SUPABASE
```

**(1) 직접 붙이기** — 아무것도 설치할 필요 없음. 키는 Supabase 대시보드의
Project Settings → API, 또는 Vercel 프로젝트의 환경변수에 있다.

```bash
SUPABASE_URL=https://<ref>.supabase.co \
SUPABASE_SECRET_KEY=<service_role 또는 sb_secret> \
  node scripts/ops/ops-backup-db.mjs
```

**(2) `.env`에 한 줄씩 넣기** — 한 번 넣으면 이후로는 인자 없이 돈다. `.env`는
`.gitignore`에 있다. 이게 CLI 의존을 없애는 가장 확실한 방법이다.

**(3) 셸 프로필이나 비밀번호 관리자에서 export** — 쓰는 도구에 맞게.

**(4) `supabase` CLI가 이미 깔려 있다면** 거기서 꺼내 써도 된다. 편의일 뿐,
필수가 아니다. 값이 화면에 찍히지 않게 명령 치환으로:

```bash
SUPABASE_URL=https://<ref>.supabase.co \
SUPABASE_SECRET_KEY="$(supabase projects api-keys --project-ref <ref> -o json \
  | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);process.stdout.write(j.find(k=>k.name==='service_role').api_key)})")" \
  node scripts/ops/ops-migration-audit.mjs --skip-notion
```

Notion 쪽(`NOTION_API_KEY`, `NOTION_DB_*`)도 같은 방식이다 — 다만 그쪽은 이미
`.env`에 있으므로 손댈 일이 없다.

### Supabase CLI — 프로젝트 전용 (`sb.sh`)

모든 ops 스크립트는 Supabase CLI를 `scripts/ops/sb.sh`로만 부른다.

- **CLI 버전**: `package.json`의 devDependency `supabase`(정확한 버전 고정)를 쓴다. 시스템에
  깔린 `supabase`와 무관하고, 올리려면 `pnpm add -D -E supabase@<버전>`.
- **인증**: SNUMPS 공용 계정의 Personal Access Token(`sbp_...`)을 레포 루트의
  `.env.supabase-token`(`.gitignore`의 `.env.*`로 제외, 권한 600)에 두고, 실행할 때마다 그 프로세스에만
  넘긴다. 전역 `supabase login` 세션(개인 계정)은 읽지도 바꾸지도 않는다. 토큰 파일이 없으면 멈춘다
  (전역 세션으로 돌려야 할 때만 `SB_USE_GLOBAL_LOGIN=1`).
- **왜 `supabase login`이 아닌가**: CLI는 로그인 세션을 OS 키링에 사용자당 하나로 저장한다.
  2026-12-16 실측으로 HOME을 바꿔도 같은 키링을 쓰는 것을 확인했다 — 프로젝트별 로그인 세션은
  만들 수 없고, 프로젝트에서 `supabase login`을 하면 개인 계정 세션이 바뀐다.

```bash
bash scripts/ops/sb.sh login    # 토큰 입력(화면에 안 보임) → prod·dev가 보이는지 검증 → 저장
bash scripts/ops/sb.sh status   # CLI 버전, 인증 출처, SNUMPS 프로젝트 두 개가 보이는지
bash scripts/ops/sb.sh logout   # 토큰 파일 삭제 (토큰 폐기는 대시보드에서)
bash scripts/ops/sb.sh migration list --linked   # 그 밖의 인자는 CLI에 그대로
```

토큰 발급: Supabase 대시보드(SNUMPS 계정) → Account → Access Tokens. `login`은 터미널에서 직접
실행한다 — 에이전트 대화창에서 `!`로 돌리면 토큰이 대화 기록에 남는다.

## 개인정보

`ops-backup-db.mjs`의 산출물에는 이메일·전화번호·학번이 들어 있다. 저장 위치(`backups/`)는
`.gitignore`에 있고, 스크립트는 **값을 화면에 찍지 않으며** 기존 파일을 덮어쓰지 않는다.
관리자 화면의 명부 엑셀도 같은 개인정보를 담는다 — 내려받을 때마다 감사 로그(`private-info.export`)가 남는다.

## 운영 데이터를 바꾸는 것

위 표의 Node 스크립트 가운데 운영 데이터(행)를 쓰는 것은 아래다. 전부 **미리보기가
기본**이고, 바꾸려면 인자나 확인 입력이 있어야 한다.

| 스크립트                              | 바꾸는 인자·확인                                                         |
| ------------------------------------- | ------------------------------------------------------------------------ |
| `ops-repair-seminar-schedules.mjs`    | `apply`                                                                  |
| `ops-notion-backfill-seminars.mjs`    | `apply`                                                                  |
| `ops-assets-private.mjs`              | `--apply`                                                                |
| `ops-add-member.mjs`                  | `yes` 입력 (+ prod면 ref 입력)                                           |
| `ops-fix-approval-dates.mjs`          | `yes` 입력 (+ prod면 ref 입력), `--dry-run`이면 쓰지 않음                |
| `ops-notion-backfill-body.mjs`        | `yes` 입력 (+ prod면 ref 입력), `--dry-run`이면 쓰지 않음                |
| `ops-notion-backfill-study-links.mjs` | 스터디별 `y` + `yes` 입력 (+ prod면 ref 입력), `--dry-run`이면 쓰지 않음 |
| `ops-promote-regular.ts`              | `--apply` + 대상 ref 입력. 없으면 후보 수·회원 id만 출력                 |

`ops-promote-regular.ts`는 TypeScript다 — 매일 승급 cron과 같은 순수 판정 함수
(`src/lib/domain/member-activity.ts`)를 상대 경로로 가져오므로 `node`가 아니라
`npx tsx scripts/ops/ops-promote-regular.ts`로 돌린다(snumps-webpage/D-000080).

`ops-charter-import.ts`는 회칙 원본 docx 두 개에서 시드 마이그레이션
(`supabase/migrations/20261219000100_charter_seed.sql`)을 만들고 원문과 대조한다. DB에는
쓰지 않는다 — 시드는 마이그레이션으로 적용된다. 도메인 모듈을 `.ts` 확장자로 가져오므로
`node scripts/ops/ops-charter-import.ts`로 바로 돈다(Node 24의 타입 지우기). `--write`는 시드
파일을 다시 쓰고, `--verify-git c4be05a`는 개정 전 판을 그 커밋의 `charter-text.ts`와 대조한다.
개정 후 판은 언제나 `charter-text-2026-12-19.json`(공개 화면이 DB로 옮겨 가며 지운
`charter-text.ts`의 마지막 내용)과 대조한다.

표의 나머지 Node 스크립트는 읽기만 한다(2026-10-14, 각 파일에서 쓰기 호출을 찾아
확인 — 남은 POST는 노션 DB 조회뿐). 셸 스크립트 `release-prod.sh`·`ops-push-prod.sh`는
운영 DB에 마이그레이션을 적용한다.

## 배포된 사이트가 최신인지 — `check-deployed.mjs`

```bash
node scripts/ops/check-deployed.mjs                    # 운영 도메인 vs origin/main (먼저 fetch)
node scripts/ops/check-deployed.mjs --ref HEAD --no-fetch
node scripts/ops/check-deployed.mjs https://<프리뷰>.vercel.app
```

사이트가 스스로 밝히는 빌드 정보(`GET /api/version` — 커밋, 앱 키, 빌드 시각)를
git과 대조한다. 빌드 정보는 `release-prod.sh`가 빌드에 넣는다(`--build-env
VITE_BUILD_*`). 앱 키(`app-key.sh`)는 문서·운영 스크립트·루트 `*.md`를 뺀 트리의
해시라, 그런 커밋만 쌓인 경우는 "앱 코드는 최신"으로 본다.

| 종료 코드 | 뜻                                                                 |
| :-------: | ------------------------------------------------------------------ |
|     0     | 최신, 또는 문서·스크립트만 다름                                    |
|     1     | 뒤처짐(배포 안 된 앱 커밋을 함께 출력), 앞섬, 갈라짐               |
|     2     | 판단 불가 — 빌드 정보 없음(이 기능 이전 배포), 모르는 커밋, 무응답 |

로그인·DB·배포 권한이 필요 없고 아무것도 바꾸지 않는다. `release-prod.sh`의 8단계도
이것으로 한 번 더 대조한다(경고만).

## 표에 없는 것들

`scripts/ops/`에는 위 표 밖에도 16개가 더 있다 — `ops-legacy-split`,
`ops-inherit-legacy`, `ops-clean-applications`, `ops-t3-gate`, `ops-check-*`,
`ops-verify-*`, `ops-diag-signup`, `ops-analyze-dash`, `ops-app-row`,
`ops-backfill-seminar-schedule`, `ops-fix-legacy-refresh`,
`ops-strip-probe-check`, `forge-session`.

이들은 **한 번 쓰고 남긴 일회성 스크립트**다. 당시의 한 번을 위해 쓰였고, 그
뒤로 손보지 않았다. 구체적으로:

- `@supabase/supabase-js`를 최상단에서 정적으로 import 한다 — `node_modules`가
  없으면 안내가 아니라 모듈 스택이 나온다.
- 일부는 **운영 데이터를 미리보기 없이 바로 쓴다.** 무엇을 하는지 파일 첫머리를
  읽지 않고 돌리지 말 것.

지금 필요해서 다시 쓰게 되거든, 위 표의 것들처럼 `requireSupabase()`를 쓰도록
고치고 표에 올릴 것.
