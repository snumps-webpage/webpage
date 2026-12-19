import {
  SUBITEM_LETTERS,
  indexDocument,
  type NodeIndex,
  type NodeInfo,
} from "./numbering.ts";
import { walk } from "./structure.ts";
import {
  isRef,
  type AddendumBlock,
  type CharterNode,
  type RefSegment,
  type Segment,
} from "./types.ts";

/**
 * 상호참조를 글자로 만든다. 참조는 대상 노드 id만 저장하므로, 같은 참조가
 * 판마다 그 판의 번호로 표시된다(조문이 신설돼 번호가 밀려도 따라간다).
 */

/** 다른 문서(세칙 → 회칙 등)의 노드. 표시할 때 문서 제목을 앞에 붙인다. */
export interface ExternalTarget {
  info: NodeInfo;
  documentId: string;
  documentTitle: string;
}

export interface RefContext {
  /** 참조하는 글이 있는 문서(같은 판)의 색인 */
  local: NodeIndex;
  /** 다른 문서의 노드 — 없으면 같은 문서 안만 찾는다 */
  external?: ReadonlyMap<string, ExternalTarget>;
}

export const refContext = (
  body: readonly CharterNode[],
  addenda: readonly AddendumBlock[] = [],
  external?: ReadonlyMap<string, ExternalTarget>,
): RefContext => ({ local: indexDocument(body, addenda), external });

/** 대상 위치를 참조 표기로. 표기가 대상에 맞지 않으면 null. */
export function refLabel(info: NodeInfo, style?: RefSegment["style"]) {
  const a = info.articleNo;
  const p = info.paragraphNo;
  const prefix = info.addendumBlock === null ? "" : "부칙 ";
  const article = a === null ? null : `${prefix}제${a}조`;
  switch (style) {
    case "article":
      return info.kind === "article" ? article : null;
    case "article-paragraph":
      return info.kind === "paragraph" ? `${article} ${p}항` : null;
    case "paragraph":
      return info.kind === "paragraph" ? `제${p}항` : null;
    case undefined:
      break;
  }
  switch (info.kind) {
    case "chapter":
      return `제${info.chapterNo}장`;
    case "article":
      return article;
    case "paragraph":
      return `${article} ${p}항`;
    case "item":
    case "subitem": {
      if (info.itemNo === null) return null; // 번호 없는 호는 가리킬 이름이 없다
      const base = `${article}${p === null ? "" : ` ${p}항`} ${info.itemNo}호`;
      if (info.kind === "item") return base;
      return `${base} ${SUBITEM_LETTERS[info.subitemNo! - 1]}목`;
    }
  }
}

export type ResolvedPart =
  | { kind: "text"; text: string }
  | {
      kind: "ref";
      /** 화면에 보일 글자. 대상이 없으면 "(없는 조문)" */
      text: string;
      targetId: string;
      /** 다른 문서의 노드면 그 문서 id, 같은 문서면 null */
      documentId: string | null;
      problem: "missing" | "style" | null;
    };

export const MISSING_REF_TEXT = "(없는 조문)";

/** 글 조각을 표시 단위로 푼다 — 공개 화면은 ref 부분을 링크로 만든다. */
export function resolveSegments(
  text: readonly Segment[],
  ctx: RefContext,
): ResolvedPart[] {
  return text.map((s): ResolvedPart => {
    if (!isRef(s)) return { kind: "text", text: s.t };
    const local = ctx.local.get(s.ref);
    const ext = local ? undefined : ctx.external?.get(s.ref);
    const info = local ?? ext?.info;
    if (!info)
      return {
        kind: "ref",
        text: MISSING_REF_TEXT,
        targetId: s.ref,
        documentId: null,
        problem: "missing",
      };
    const label = refLabel(info, s.style);
    return {
      kind: "ref",
      text:
        label === null
          ? MISSING_REF_TEXT
          : ext
            ? `${ext.documentTitle} ${label}`
            : label,
      targetId: s.ref,
      documentId: ext ? ext.documentId : null,
      problem: label === null ? "style" : null,
    };
  });
}

/** 글 조각 → 평문. 참조는 그 판의 번호로 쓴다. */
export const renderSegments = (text: readonly Segment[], ctx: RefContext) =>
  resolveSegments(text, ctx)
    .map((p) => p.text)
    .join("");

export interface RefProblem {
  /** 참조가 들어 있는 노드 */
  nodeId: string;
  targetId: string;
  problem: "missing" | "style";
}

/**
 * 가리키는 노드가 없거나 표기가 대상에 맞지 않는 참조. 공포는 "missing"이
 * 하나라도 있으면 거부한다(flow_promulgate_charter_amendment도 같은 검사).
 */
export function findRefProblems(
  nodes: Iterable<CharterNode>,
  ctx: RefContext,
): RefProblem[] {
  const out: RefProblem[] = [];
  for (const n of nodes)
    for (const part of resolveSegments(n.text, ctx))
      if (part.kind === "ref" && part.problem)
        out.push({
          nodeId: n.id,
          targetId: part.targetId,
          problem: part.problem,
        });
  return out;
}

/** 문서 하나(본문 + 부칙)의 참조 문제. */
export const documentRefProblems = (
  body: readonly CharterNode[],
  addenda: readonly AddendumBlock[] = [],
  external?: ReadonlyMap<string, ExternalTarget>,
) =>
  findRefProblems(
    [...walk(body), ...addenda.flatMap((b) => [...walk(b.nodes)])],
    refContext(body, addenda, external),
  );

/** 문서 하나의 노드를 다른 문서에서 참조할 수 있게 내놓는다. */
export function externalTargets(
  documentId: string,
  documentTitle: string,
  body: readonly CharterNode[],
  addenda: readonly AddendumBlock[] = [],
): Map<string, ExternalTarget> {
  const out = new Map<string, ExternalTarget>();
  for (const [id, info] of indexDocument(body, addenda))
    out.set(id, { info, documentId, documentTitle });
  return out;
}
