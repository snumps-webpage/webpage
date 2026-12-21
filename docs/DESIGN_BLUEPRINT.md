# SNUMPS Design Blueprint — 종이(학술지) 디자인

> 사이트는 앱이 아니라 **학술지의 한 쪽**처럼 보인다. 승인된 시안은 `.tmp/design/project/`의
> `D-*.dc.html`(데스크톱)·`P-*.dc.html`(폰 390px). 값이 이 문서와 다르면 시안을 따른다.
> 구현: 토큰·기본 요소 `src/lib/styles/paper.css`, 컴포넌트 `src/lib/components/paper/`(목록은 `docs/COMPONENTS.md` §1).

## 1. 적용 범위와 단계

| 단계 | 범위                                                                            | 상태 |
| ---- | ------------------------------------------------------------------------------- | ---- |
| 1    | 토대(토큰·컴포넌트), 사이트 머리말·꼬리말, 모든 공개 쪽(`(public)/**`), 오류 쪽 | 완료 |
| 2    | 회원 쪽(`(member)`, `(applicant)`, 로그인 후 `/` 대시보드)                      | 완료 |
| 3    | 관리 쪽(`(admin)`)                                                              | 완료 |

**개편 완료 (2026-12-21).** 사이트 전체가 이 시스템 하나로 그려진다. 옛 `src/lib/manuscript.css`(`--latex-*` 토큰,
`paper-*`·`.notice`·`.empty` 같은 전역 클래스)와 `ManuscriptHeader`는 삭제했다. 옛 파일에서 아직 화면에 쓰이던 것은 옮겼다:
전역 기본 요소(`* { box-sizing }`, 꼬리말을 아래로 미는 `body` 세로 flex, 입력 칸·맨 `button`의 기본 모양)는 `paper.css`
base 절로, 특정 쪽의 여백·정렬(관리 `data-freshness`, 회원 기록 꼬리, 세미나 포스터 꼬리 등)은 그 컴포넌트로.
옛 전역 규칙이 새던 자리(빈 목록의 ∅ 점선 상자, 짙은 `.notice` 상자, `/archive/activities` 필터 가운데 정렬)는 종이
디자인대로 두었다(`Notice`, 각 컴포넌트의 빈 목록 스타일). 세미나 포스터 이미지는 자기 이름(`--poster-*`, `poster-symbol`)만
쓰고 전역 CSS에 기대지 않는다.

서버 코드(load·action·라우트·가드)는 디자인 작업에서 바꾸지 않는다.

## 2. 철칙

- 직각 모서리, 그림자 없음, 그라데이션 없음, 강조색은 navy 하나.
- 위계는 글꼴·크기·규칙선으로 만든다. 상자·카드·알약을 쓰지 않는다.
- 규칙선: 얇은 선 `--rule`(항목 사이), 2px 먹선 `--rule-strong`(쪽 제목 아래, 꼬리말 위, 표 위아래).
- **라이트 전용.** 다크 모드와 테마 토글은 새 머리말·꼬리말로 바꾸며 사이트 전체에서 없앴다
  (`src/lib/theme.ts` 삭제). 다시 넣으려면 토큰 값만 바꾸는 방식으로 설계부터 다시 한다.

## 3. 토큰 (`paper.css` `:root`)

2026-12-21: 바탕을 미색(`#f7f4ee`)에서 흰색으로 바꾸고, 선·메타 색을 따뜻한 회색에서 중성 회색으로 맞췄다(사용자: "너무 누렇다").

| 토큰                                           | 값                                               | 쓰임                                                    |
| ---------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| `--paper` / `--paper-raised`                   | `#ffffff` / `#ffffff`                            | 바탕 / 입력 칸                                          |
| `--ink`                                        | `#1b1f24`                                        | 글자, 2px 선                                            |
| `--ink-2` / `--ink-3`                          | `#3a3f46` / `#5a5f66`                            | 보조 본문 / 방주·도움말                                 |
| `--meta`                                       | `#5f6670`                                        | mono 메타 줄, 꼬리말                                    |
| `--section-no`                                 | `#6e7681`                                        | §번호 (흰 바탕 4.6:1)                                   |
| `--rule` / `--rule-row`                        | `#dcdfe3` / `#eceef1`                            | 얇은 선 / 표 행 선                                      |
| `--rule-button` / `--rule-control`             | `#b8bec6` / `#868e98`                            | 보조 버튼 테 / 입력 칸 테(3.3:1, WCAG 1.4.11)           |
| `--accent` / `--accent-hover`                  | `#1d3a55` / `#0f2236`                            | 링크, 주 버튼, 현재 쪽 표시, 초점 고리                  |
| `--warn-ink` / `--warn-rule`                   | `#6b4f15` / `#d9c49b`                            | 경고 태그·안내                                          |
| `--danger-ink` / `--danger-rule`               | `#8a1d1d` / `#d8aaa3`                            | 오류                                                    |
| `--font-serif` / `--font-sans` / `--font-mono` | Noto Serif KR / IBM Plex Sans KR / IBM Plex Mono | 제목·읽는 글 / UI(내비·버튼·폼·메타) / 숫자·§·날짜·라벨 |
| `--sheet-max` / `--sheet-pad`                  | 1120px / 32px(폰 20px)                           | 지면 폭·여백                                            |
| `--golden` / `--gutter`                        | 1.618fr 1fr / 40px                               | 본문:방주 격자                                          |
| `--touch`                                      | 44px                                             | 최소 터치 크기                                          |

글꼴은 `src/app.html`의 Google Fonts 한 줄이 위 세 가족만 불러온다. 수식 조판(KaTeX·MathJax)은 없다.
세미나 포스터 이미지(`poster/SeminarPoster.svelte`)는 자기 글꼴(Noto Sans KR·JetBrains Mono·STIX Two Text)을 스스로 불러온다.

## 4. 지면과 격자

- `Sheet`: 가운데 지면, 최대 1120px, 좌우 32px(폰 20px). size container다.
- `Golden`: 본문 1.618 : 방주 1, 방주 왼쪽에 얇은 선. **container query**로 자기 폭 720px 미만이면 한 단이 되고
  방주는 본문 바로 아래 작은 주석(2px 왼쪽 선)으로 내려온다. 메타데이터처럼 먼저 읽어야 할 방주는 `asideFirst`.
- 회칙 조문(`charter/CharterText`)은 같은 격자를 조마다 쓴다: 본문 열에 조·항·호, 방주에 마지막 개정과 관련 세칙.
- 반응형은 뷰포트가 아니라 컴포넌트 자기 폭(`@container`)을 기준으로 한다. 뷰포트 media query는 지면 여백·글꼴 같은
  전역 값에만 쓴다.

## 5. 쪽 구성

- 머리말(`SiteHeader`): 로고 + 명조 "SNUMPS", 텍스트 내비, 현재 쪽은 2px navy 밑줄(`aria-current="page"`).
  자기 폭 880px 미만: 로고 + (손님이면 로그인) + ≡ 버튼. ≡는 disclosure — `aria-expanded`·`aria-controls`,
  열면 첫 링크로 초점, Esc로 닫고 버튼으로 초점 복귀, 이동하면 닫힘. 고정(sticky)하지 않는다.
- 쪽 머리(`PageHead`): mono 메타 줄 → 명조 h1(44px, 폰 28px) → 리드 → 2px 먹선. 쪽마다 h1은 하나.
- 절 제목(`SectionHeading`): mono 번호(`§1`, `1.1`)가 제목 이름의 일부다.
- 꼬리말(`SiteFooter`): 위 2px 먹선, 저작권 · 회장단 연락처(mono) · Instagram/YouTube.
- 회원·신청자 쪽(`account/MemberPage`): 지면 → (회원 설정이면 형제 메뉴) → `PageHead` → 본문. 대시보드는 `Golden` —
  본문 맨 위에 "오늘"(오늘 KST에 체크인할 수 있는 출석 이벤트와 "현장에서 발표자가 알려 주는 링크로 체크인" 안내 — 체크인 주소는 숨긴 링크(PRES-04)라 싣지 않음, 없으면 없음),
  §1 활동과 출석(참여 신청·취소), §2 내 스터디, §3 개설 신청, 방주에 회칙 지위(준회원은 "정회원까지 n / 3 활동",
  그 밖에는 "정회원 · 활동 n회")·내 정보(펼쳐서 수정)·데이터 기준 시각.
  폰 하단 탭 막대(시안 `P-Dashboard`)는 넣지 않았다: 시안은 머리말의 ≡ 버튼을 탭 막대로 바꾸는데, 그러려면 손님·관리
  쪽이 같이 쓰는 `SiteHeader`의 좁은 화면 동작과 루트 레이아웃을 바꿔야 하고, 탭 네 곳(내 활동·세미나·스터디·더보기)은
  ≡ 메뉴의 "회원" 묶음에 이미 있다.
- 첫 화면(손님 `/`): `Cover`(표지 — 오른쪽에 황금 직사각형·나선 작도선, 폰은 오른쪽 아래 작은 그림) → 초록(ABSTRACT +
  방주 각주) → §1 최근 세미나(공개 아카이브의 최신 4개 — 가장 최근 것은 본문 열에 크게, 나머지는 방주 열, 폰은 한 단;
  없으면 절째 빠지고 활동이 §1) → §2 활동 → 회원 등록.

## 6. 요소

- 버튼: 주 = navy 채움 + 흰 글자, 보조 = 1px 테. 높이 44px 이상(큰 것 48px, 폰 표지 50px).
- 상태: 테두리 글자(`Tag`) — 알약·채움 금지.
- 표: booktabs(`DataTable`) — 위아래 2px 먹선, 머리 아래 1px 먹선, 옅은 행 선, 세로선 없음, 캡션 "표 n · …"는 위.
  자기 폭 560px 미만이면 행이 쌓인 목록이 된다(행 머리 열이 제목, 나머지는 "라벨 값").
- 그림: `figcaption`에 "그림 n".
- 폼: `Field` + `p-input`/`p-select`/`p-textarea`. 라벨은 sans, 오류는 칸 아래 글로, `aria-invalid`·`aria-describedby` 연결.
  절은 `p-form-section`(사이 얇은 선), 제출 줄은 `p-form-actions`(위 2px 먹선). 라디오·체크박스는 `p-choice`(테 상자,
  고르면 navy 테와 왼쪽 2px) 또는 `p-check`(테 없는 줄). 필수 표시 `*`는 `aria-hidden`이다.
- 기록 목록: `p-items`/`p-item` — mono 메타 줄, 명조 제목, 오른쪽에 태그·행동. 빈 목록은 `p-empty`.
- 안내: `Notice` — 얇은 테 + 2px 왼쪽 선(정보 navy, 경고 갈색, 오류 적색).

## 7. 접근성

- 랜드마크: `header` · `nav`(이름 있음) · `main#main` · `footer`, 첫 탭에 "본문으로 건너뛰기".
- 제목 순서를 건너뛰지 않는다. 글자 대비 4.5:1 이상(토큰이 보장), 입력 테 3:1 이상.
- 초점 고리: 2px navy outline, offset 2px — 모든 링크·버튼·입력.
- `prefers-reduced-motion`: 애니메이션·전환·view transition을 끈다. 필수 모션은 없다.
- 장식 SVG는 `aria-hidden`.

## 8. 바꿀 때 검증

- `pnpm check`, `pnpm exec vitest run`, `pnpm lint`, `pnpm build`.
- 실측 서버(`scripts/measure/README.md`)에서 1280px·390px로 모든 쪽(공개·신청자·회원·관리): 200, 콘솔 오류 0,
  가로 스크롤 없음, h1 하나, 옛 클래스 없음, 주요 컨트롤 키보드 도달과 초점 고리, ≡ 메뉴·관리 메뉴 키보드 열기/닫기,
  회칙 앵커(`#제N조`, `#제N장`, `#부칙`, `#n-<id>`) 위치.
- 세미나 신청·수정 쪽의 포스터 미리보기 제목은 h1이 아니다(`role="heading" aria-level="3"`) — 쪽의 h1은 `PageHead` 하나.
- `/admin/mail/broadcast`는 예전에 dev 서버(실측 서버 포함)에서만 500이었다: `ssr.noExternal`로 묶은 CommonJS
  `sanitize-html`을 dev SSR 실행기가 ESM으로 평가해 `require is not defined`. `vite.config.ts`의
  `ssr.optimizeDeps.include`로 dev에서 미리 변환한다. 운영 빌드는 원래 영향이 없었다(빌드가 CommonJS 경계를 묶고,
  빌드된 모듈과 Vercel 함수가 require(esm) 없이 로드됨 — `sanitize-cjs.test.ts`).
