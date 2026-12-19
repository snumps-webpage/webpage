/**
 * 회칙·세칙 본문 트리 (docs/specs/2026-12-19-charter-db-design.md §2).
 *
 * 번호는 저장하지 않는다 — 위치에서 계산한다(numbering.ts). 상호참조는 대상
 * 노드의 영구 id로 저장하고, 표시할 때 그 판의 번호로 글자를 만든다(refs.ts).
 *
 * 이 폴더는 의존성이 없다(zod·$lib 없음). 서버 스키마(schemas/charter.ts),
 * 이관 스크립트(scripts/ops/ops-charter-import.ts, node가 직접 실행), 화면이 같이
 * 쓰므로 상대 import는 `.ts` 확장자를 붙인다.
 */

export const NODE_KINDS = [
  "chapter", // 장
  "article", // 조
  "paragraph", // 항 ①②…
  "item", // 호 1. 2.…
  "subitem", // 목 가. 나.…
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

/**
 * 참조 표기. 원문에 실제로 있는 꼴만 둔다:
 *   article            "제16조"
 *   article-paragraph  "제11조 1항"
 *   paragraph          "제1항" (같은 조 안의 항)
 * 생략하면 대상 종류로 정한다(장 "제4장", 조 "제16조", 항 "제11조 1항",
 * 호 "제17조 3항 4호", 목 "… 가목").
 */
export const REF_STYLES = [
  "article",
  "article-paragraph",
  "paragraph",
] as const;
export type RefStyle = (typeof REF_STYLES)[number];

export type TextSegment = { t: string };
export type RefSegment = { ref: string; style?: RefStyle };
export type Segment = TextSegment | RefSegment;

export interface CharterNode {
  /** 영구 id — 번호가 바뀌어도 같은 조문. 앵커 `#n-<id>`에 그대로 쓴다. */
  id: string;
  kind: NodeKind;
  /** 장 제목, 조 제목(괄호 안). 장·조에만 있고 그 밖에는 없다. */
  title?: string;
  /**
   * 번호 없는 호 — 원문이 "- "로 나열한 경우(개정 전 제17조 ①). 호에만 있다.
   * 번호를 쓰지 않고 다음 호의 번호도 밀지 않는다.
   */
  unnumbered?: true;
  text: Segment[];
  children: CharterNode[];
}

/** 판에 누적되는 부칙 한 묶음 — 개정안 하나의 부칙. 조는 묶음마다 제1조부터 센다. */
export interface AddendumBlock {
  /** 이 부칙을 만든 개정안. 이관한 최초 판에 원래 있던 부칙이면 null. */
  amendmentId: string | null;
  nodes: CharterNode[];
}

export const CHARTER_LIMITS = {
  /** 노드 id — 앵커에 쓰이므로 URL에 안전한 글자만. */
  nodeIdMax: 40,
  title: 100,
  /** 글자 조각 하나 */
  segmentText: 2000,
  segmentsPerText: 100,
  /** 장·조 수 (문서 전체) */
  articles: 300,
  chapters: 50,
  /** ①…㊿ */
  paragraphs: 50,
  items: 50,
  /** 가…하 */
  subitems: 14,
  /** 문서 하나(본문+부칙)의 노드 수 */
  nodes: 3000,
  addendumBlocks: 200,
  amendmentTitle: 100,
  amendmentReason: 5000,
  documentTitle: 100,
  draftsPerAmendment: 20,
} as const;

export const NODE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export const isRef = (s: Segment): s is RefSegment => "ref" in s;
