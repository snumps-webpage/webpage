/**
 * 회칙·세칙 공개 화면의 표시 모양 (docs/specs/2026-12-19-charter-db-design.md §4).
 * 서버(`$lib/server/public/charter.ts`)가 판 트리를 이 모양으로 풀어 보내고,
 * 화면(`$lib/components/charter/`)은 그대로 그린다 — 번호·참조 글자·링크는 모두
 * 서버에서 계산한다. 클라이언트 코드에서도 쓰므로 서버 모듈을 import하지 않는다.
 */

export type ViewKind = "chapter" | "article" | "paragraph" | "item" | "subitem";

/** 본문 글 한 조각. 참조는 href가 있고, 가리키는 조문이 없으면 missing. */
export interface ViewPart {
  text: string;
  href: string | null;
  missing?: true;
}

export interface ViewLink {
  text: string;
  href: string | null;
}

export interface ViewNode {
  id: string;
  kind: ViewKind;
  /** 계산한 번호 표시: "제3장", "제5조", "②", "4.", "-", "나." */
  label: string;
  title: string | null;
  unnumbered: boolean;
  /** 사람이 읽는 앵커("제5조", "제3장", "부칙제1조"). 영구 앵커 `n-<id>`는 늘 붙는다 */
  anchor: string | null;
  parts: ViewPart[];
  children: ViewNode[];
  /** 조가 마지막으로 바뀐 개정(첫 판 그대로면 null) */
  amended: ViewLink | null;
  /** 이 조를 근거로 한 세칙 */
  bylaws: ViewLink[];
}

/** 개정안 하나의 부칙 묶음 */
export interface ViewAddendum {
  /** 만든 개정(이관한 최초 판의 부칙이면 null) */
  amendment: ViewLink | null;
  nodes: ViewNode[];
}

export interface ViewDocument {
  id: string;
  title: string;
  body: ViewNode[];
  addenda: ViewAddendum[];
}

export const AMENDMENT_KIND_LABEL: Record<string, string> = {
  enactment: "제정",
  partial: "일부개정",
  full: "전부개정",
};

export const PROPOSER_LABEL: Record<string, string> = {
  "executive-meeting": "임원진 회의",
  "special-committee": "특별위원회",
};

export const MISSING_DATE = "일자 미기록";

/** 날짜("YYYY-MM-DD")를 그대로 보이고, 모르면(null) "일자 미기록". */
export const dateText = (d: string | null | undefined) => d ?? MISSING_DATE;

/** 표시용 문서 경로 */
export const documentPath = (kind: string, id: string) =>
  kind === "charter"
    ? "/about/charter"
    : `/about/bylaws/${encodeURIComponent(id)}`;
export const amendmentPath = (id: string) =>
  `/about/charter/amendments/${encodeURIComponent(id)}`;
export const editionPath = (id: string) =>
  `/about/charter/editions/${encodeURIComponent(id)}`;

/**
 * 조문 옆 "개정 2026-12-19" 표시. 공포일을 모르면 개정명으로 — 개정명이 이미
 * "…개정"으로 끝나면 그대로 쓴다("2026-12-19 개정").
 */
export function amendmentMark(
  a: { title: string; promulgatedAt: string | null },
  change: "added" | "changed" = "changed",
): string {
  const verb = change === "added" ? "신설" : "개정";
  if (a.promulgatedAt) return `${verb} ${a.promulgatedAt}`;
  if (change === "changed" && a.title.endsWith("개정")) return a.title;
  return `${verb} · ${a.title}`;
}
