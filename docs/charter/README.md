# 회칙 원본

`수문연_최종_회칙.docx` — 동아리가 확정한 현행 회칙 원본(글꼴 내장). 사이트의 `/about/charter`는 이
문서를 이관한 DB 판(`charter-editions`, 시드 `supabase/migrations/20261219000100_charter_seed.sql`)을
렌더한다(`src/lib/server/public/charter.ts` → `src/lib/components/charter/`). 예전 코드 게시본
`charter-text.ts`는 DB 화면이 같은 글자를 내는 것을 확인하고 지웠다 — 그 마지막 내용은
`scripts/ops/charter-text-2026-12-19.json`에 남아 있고 `charter-render.test.ts`가 화면 글자와 대조한다.

공개 화면 (설계 §4)

| 경로                             | 내용                                                            |
| -------------------------------- | --------------------------------------------------------------- |
| `/about/charter`                 | 현행본(앵커 `#제5조`, `#n-<노드 id>`), 조마다 마지막 개정, 부칙 |
| `/about/bylaws/[id]`             | 세칙 현행본과 근거 조문                                         |
| `/about/charter/history`         | 개정 목록(최근 것부터)과 이관한 최초 판                         |
| `/about/charter/amendments/[id]` | 공포문, 신구조문대비표, 그 개정의 부칙                          |
| `/about/charter/editions/[id]`   | 그 판의 전문과 시행 기간                                        |

옛 주소 `/about/charter/history/<식별자>`는 개정 목록으로 308 리디렉트한다.

`history/` — 교체된 이전 원본. `수문연_회칙_2026-12-19_개정전.docx`는 2026-12-19 개정 전 현행본이다.

## 개정할 때

1. 확정된 개정본 docx를 받아 이 폴더의 원본을 교체하고, 이전 원본은 `history/`에 날짜를 붙여 옮긴다.
2. 바뀐 조문을 개정안으로 만들어 공포한다(설계 §3, 관리자 화면 `/admin/charter`) — 공개 화면은 공포된
   판을 곧바로 보인다. 문구는 원본 그대로 옮기고, 상호참조는 참조 세그먼트로 넣는다.
   - 2026-12-19에는 docx 본문을 단락 단위로 읽어 장·조·항(①…)·호(번호 목록)·부칙으로 나눴다. 같은
     변환을 이전 원본에 돌려 사이트 데이터와 완전히 일치하는지 먼저 확인한 뒤 새 원본에 적용했다.
3. 조문 번호가 바뀌면 코드와 테스트 안의 조문 인용(`제N조`)을 함께 고친다. 회칙이 코드 규칙으로 들어가
   있는 곳:
   - `src/lib/domain/member-activity.ts` — 정회원·동문 기준 활동 수, 지위 판정, 활동 인정 범위
   - `src/lib/server/services/member-standing.ts`, `maintenance.ts` — 매일 자동 정회원 승급
   - `src/lib/constants.ts` — 활동 유형
   - `src/routes/(public)/members/+page.svelte` — 회원 지위 설명의 조문 링크
4. 조문 내용이 규칙을 바꾸면(활동 수, 지위, 임기 등) 위 코드와 테스트를 함께 고치고, 결정 로그에 남긴다.
5. 테스트·프리뷰 자동 확인(`scripts/measure/preview-check.mjs`)을 거쳐 `release-prod.sh`로 배포한다.

## DB 이관 (진행 중, `docs/specs/2026-12-19-charter-db-design.md`)

두 원본은 `node scripts/ops/ops-charter-import.ts --write`로 시드 마이그레이션
`supabase/migrations/20261219000100_charter_seed.sql`(문서 1, 판 2, 2026-12-19 개정안 1)이 된다.
같은 스크립트가 개정 후 판을 `scripts/ops/charter-text-2026-12-19.json`(지운 코드 게시본)과,
`--verify-git c4be05a`이면 개정 전 판을 그 커밋의 게시본과 글자까지 대조한다. 공개 화면은 DB를 읽는다.

## 2026-12-19 개정 요약

- 제1조(목적) 신설 — 이후 조문 번호가 하나씩 밀림(옛 제1조부터 제30조까지 → 새 제2조부터 제31조까지).
- 제2조(명칭) ② 영어 명칭 표기 순서 변경.
- 제11조(임기) ① 회장단 임기 6개월 → **1년**. 부칙 제1조: 개정 뒤 처음 선출되는 회장단부터 적용.
- 제18조(비상대책위원회) ① 나열을 번호 붙은 호로.
- 제20조(세미나) "임기 초" → "매 학기 초"(정기 세미나 공지·신청).
- 상호참조 정리: 제17조 ③ 4호 → 제16조, 제22조 → 제28조, 제24조 → 제23조.
- 부칙 제1조(임기에 관한 경과조치) 신설.
