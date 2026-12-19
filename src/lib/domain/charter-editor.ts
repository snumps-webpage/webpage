import {
  externalTargets,
  indexDocument,
  isRef,
  normalizeSegments,
  refLabel,
  renderSegments,
  treeProblems,
  type AddendumBlock,
  type CharterNode,
  type ExternalTarget,
  type NodeInfo,
  type NodeKind,
  type RefSegment,
  type RefStyle,
  type Segment,
} from "$lib/domain/charter";

/**
 * 회칙 개정 초안 편집기의 순수 함수 (/admin/charter/amendments/[id]).
 * 브라우저에서 돈다 — 서버 모듈을 들이지 않는다. 트리를 고치는 함수는 모두 새
 * 트리를 돌려주고(입력은 그대로), 할 수 없는 편집이면 null이다. 모양 규칙의 원천은
 * domain/charter/structure.ts(treeProblems)이고, 여기의 "할 수 있나" 판정은 그
 * 규칙을 깨는 편집 단추를 감추기 위한 것이다 — 저장은 서버 스키마가 다시 본다.
 */

export const KIND_LABEL: Record<NodeKind, string> = {
  chapter: "장",
  article: "조",
  paragraph: "항",
  item: "호",
  subitem: "목",
};

/** 시드와 같은 꼴의 새 노드 id ("n" + 16진 11자). */
export function newNodeId(random: () => number = Math.random): string {
  let hex = "";
  for (let i = 0; i < 11; i++) hex += Math.floor(random() * 16).toString(16);
  return `n${hex}`;
}

interface Located {
  /** 이 노드가 든 형제 목록(복사한 트리 안의 실제 배열) */
  siblings: CharterNode[];
  index: number;
  parent: CharterNode | null;
  grandparent: CharterNode | null;
  /** 부모의 형제 목록 — 내어쓰기·장 넘기기용 */
  parentSiblings: CharterNode[] | null;
}

function locate(
  nodes: CharterNode[],
  id: string,
  parent: CharterNode | null = null,
  grandparent: CharterNode | null = null,
  parentSiblings: CharterNode[] | null = null,
): Located | null {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].id === id)
      return { siblings: nodes, index: i, parent, grandparent, parentSiblings };
    const found = locate(nodes[i].children, id, nodes[i], parent, nodes);
    if (found) return found;
  }
  return null;
}

const clone = (tree: readonly CharterNode[]): CharterNode[] =>
  structuredClone(tree as CharterNode[]);

export function findNode(
  tree: readonly CharterNode[],
  id: string,
): CharterNode | null {
  const at = locate(tree as CharterNode[], id);
  return at ? at.siblings[at.index] : null;
}

function blank(kind: NodeKind, makeId: () => string): CharterNode {
  const node: CharterNode = { id: makeId(), kind, text: [], children: [] };
  if (kind === "chapter" || kind === "article") node.title = "";
  return node;
}

/** 같은 목록의 호들과 번호 표시(번호 있음/"-")를 맞춘다. */
function matchItemMarks(node: CharterNode, siblings: readonly CharterNode[]) {
  if (node.kind !== "item") {
    delete node.unnumbered;
    return;
  }
  const other = siblings.find((s) => s !== node && s.kind === "item");
  if (other?.unnumbered) node.unnumbered = true;
  else delete node.unnumbered;
}

/** 이 노드 아래에 새로 둘 수 있는 자식 종류. */
export function childKinds(node: CharterNode): NodeKind[] {
  switch (node.kind) {
    case "chapter":
      return ["article"];
    case "article": {
      const first = node.children[0];
      if (first) return [first.kind];
      return ["paragraph", "item"];
    }
    case "paragraph":
      return ["item"];
    case "item":
      return ["subitem"];
    case "subitem":
      return [];
  }
}

/** 맨 위(본문 또는 부칙)에 둘 수 있는 종류. 부칙에는 조만. */
export function topKinds(
  tree: readonly CharterNode[],
  area: "body" | "addendum",
): NodeKind[] {
  if (area === "addendum") return ["article"];
  const first = tree[0];
  return first ? [first.kind] : ["chapter", "article"];
}

export interface Added {
  tree: CharterNode[];
  id: string;
}

/** 맨 위 끝에 새 노드. */
export function addTop(
  tree: readonly CharterNode[],
  kind: NodeKind,
  area: "body" | "addendum",
  makeId: () => string = newNodeId,
): Added | null {
  if (!topKinds(tree, area).includes(kind)) return null;
  const next = clone(tree);
  const node = blank(kind, makeId);
  next.push(node);
  return { tree: next, id: node.id };
}

/**
 * 자식 끝에 새 노드. 글이 있는 조에 첫 항을 더하면 그 글이 ①이 되고 새 항은 ②다
 * (항이 있는 조는 조에 글을 두지 않는다).
 */
export function addChild(
  tree: readonly CharterNode[],
  parentId: string,
  kind: NodeKind,
  makeId: () => string = newNodeId,
): Added | null {
  const next = clone(tree);
  const at = locate(next, parentId);
  if (!at) return null;
  const parent = at.siblings[at.index];
  if (!childKinds(parent).includes(kind)) return null;
  if (
    parent.kind === "article" &&
    kind === "paragraph" &&
    parent.text.length > 0
  ) {
    parent.children.push({
      id: makeId(),
      kind: "paragraph",
      text: parent.text,
      children: [],
    });
    parent.text = [];
  }
  const node = blank(kind, makeId);
  parent.children.push(node);
  matchItemMarks(node, parent.children);
  return { tree: next, id: node.id };
}

/** 바로 뒤에 같은 종류의 새 노드. */
export function addSiblingAfter(
  tree: readonly CharterNode[],
  id: string,
  makeId: () => string = newNodeId,
): Added | null {
  const next = clone(tree);
  const at = locate(next, id);
  if (!at) return null;
  const node = blank(at.siblings[at.index].kind, makeId);
  at.siblings.splice(at.index + 1, 0, node);
  matchItemMarks(node, at.siblings);
  return { tree: next, id: node.id };
}

export function removeNode(
  tree: readonly CharterNode[],
  id: string,
): CharterNode[] | null {
  const next = clone(tree);
  const at = locate(next, id);
  if (!at) return null;
  at.siblings.splice(at.index, 1);
  return next;
}

/**
 * 형제 사이에서 한 칸 위(-1)·아래(+1). 장의 첫 조를 위로 올리면 앞 장의 끝으로,
 * 마지막 조를 내리면 다음 장의 처음으로 간다.
 */
export function moveNode(
  tree: readonly CharterNode[],
  id: string,
  dir: -1 | 1,
): CharterNode[] | null {
  const next = clone(tree);
  const at = locate(next, id);
  if (!at) return null;
  const target = at.index + dir;
  if (target >= 0 && target < at.siblings.length) {
    const [node] = at.siblings.splice(at.index, 1);
    at.siblings.splice(target, 0, node);
    return next;
  }
  if (
    at.siblings[at.index].kind === "article" &&
    at.parent?.kind === "chapter" &&
    at.parentSiblings
  ) {
    const p = at.parentSiblings.indexOf(at.parent);
    const chapter = at.parentSiblings[p + dir];
    if (!chapter || chapter.kind !== "chapter") return null;
    const [node] = at.siblings.splice(at.index, 1);
    if (dir === -1) chapter.children.push(node);
    else chapter.children.unshift(node);
    return next;
  }
  return null;
}

/**
 * 한 칸 옮길 수 있나 — `siblings`·`index`는 노드의 자리, `parent`·`parentSiblings`는
 * 장 넘기기용(조만). 트리를 복사하지 않는다.
 */
export function canMove(
  siblings: readonly CharterNode[],
  index: number,
  dir: -1 | 1,
  parent: CharterNode | null,
  parentSiblings: readonly CharterNode[] | null,
): boolean {
  const target = index + dir;
  if (target >= 0 && target < siblings.length) return true;
  if (siblings[index]?.kind !== "article" || parent?.kind !== "chapter")
    return false;
  const p = parentSiblings?.indexOf(parent) ?? -1;
  return parentSiblings?.[p + dir]?.kind === "chapter";
}

const DEEPER: Partial<Record<NodeKind, NodeKind>> = {
  paragraph: "item",
  item: "subitem",
};
const SHALLOWER: Partial<Record<NodeKind, NodeKind>> = {
  subitem: "item",
  item: "paragraph",
};

/** 들여쓰기를 할 수 있나 — `prev`는 바로 앞 형제. 편집 단추가 트리를 복사하지 않고 묻는다. */
export function canIndent(
  node: CharterNode,
  prev: CharterNode | undefined,
): boolean {
  const kind = DEEPER[node.kind];
  if (!kind || !prev || prev.kind !== node.kind) return false;
  if (prev.children.length > 0 && prev.children[0].kind !== kind) return false;
  if (node.children.length === 0) return true;
  return (
    DEEPER[kind] !== undefined &&
    node.children.every((c) => c.children.length === 0)
  );
}

/** 내어쓰기를 할 수 있나 — `parent`는 지금 부모. */
export function canOutdent(
  node: CharterNode,
  parent: CharterNode | null,
): boolean {
  const kind = SHALLOWER[node.kind];
  return (
    !!kind &&
    parent?.kind === kind &&
    node.children.every((c) => c.children.length === 0)
  );
}

/**
 * 들여쓰기: 바로 앞 형제의 마지막 자식이 된다 — 항 → 앞 항의 호, 호 → 앞 호의 목.
 * 딸린 호는 목이 된다(목 아래에는 더 둘 수 없으므로 목이 딸린 호는 못 한다).
 */
export function indentNode(
  tree: readonly CharterNode[],
  id: string,
): CharterNode[] | null {
  const next = clone(tree);
  const at = locate(next, id);
  if (!at) return null;
  const node = at.siblings[at.index];
  const prev = at.siblings[at.index - 1];
  if (!canIndent(node, prev)) return null;
  const kind = DEEPER[node.kind]!;
  at.siblings.splice(at.index, 1);
  node.kind = kind;
  for (const c of node.children) {
    c.kind = DEEPER[kind]!;
    delete c.unnumbered;
  }
  prev.children.push(node);
  matchItemMarks(node, prev.children);
  return next;
}

/**
 * 내어쓰기: 부모 바로 뒤의 형제가 된다 — 목 → 호, (항 아래의) 호 → 항.
 * 딸린 목은 호가 된다. 조 바로 아래의 호는 내어쓸 곳이 없다.
 */
export function outdentNode(
  tree: readonly CharterNode[],
  id: string,
): CharterNode[] | null {
  const next = clone(tree);
  const at = locate(next, id);
  if (!at || !at.parentSiblings) return null;
  const node = at.siblings[at.index];
  if (!canOutdent(node, at.parent)) return null;
  const kind = SHALLOWER[node.kind]!;
  at.siblings.splice(at.index, 1);
  node.kind = kind;
  for (const c of node.children) {
    c.kind = DEEPER[kind]!;
    matchItemMarks(c, node.children);
  }
  const p = at.parentSiblings.indexOf(at.parent!);
  at.parentSiblings.splice(p + 1, 0, node);
  matchItemMarks(node, at.parentSiblings);
  return next;
}

export function setTitle(
  tree: readonly CharterNode[],
  id: string,
  title: string,
): CharterNode[] {
  const next = clone(tree);
  const node = findNode(next, id);
  if (node && node.title !== undefined) node.title = title;
  return next;
}

export function setText(
  tree: readonly CharterNode[],
  id: string,
  text: readonly Segment[],
): CharterNode[] {
  const next = clone(tree);
  const node = findNode(next, id);
  if (node) node.text = normalizeSegments(text);
  return next;
}

// ---- 글 조각 편집 -----------------------------------------------------------------

/**
 * 편집용 글 조각: 글과 참조가 번갈아 오고 글로 시작해 글로 끝난다(빈 글 포함).
 * 짝수 자리가 글 칸(textarea), 홀수 자리가 참조 칩이다.
 */
export type PaddedSegments = Segment[];

export function padSegments(text: readonly Segment[]): PaddedSegments {
  const out: Segment[] = [];
  for (const s of normalizeSegments(text)) {
    if (isRef(s)) {
      if (out.length === 0 || isRef(out[out.length - 1])) out.push({ t: "" });
      out.push(s);
    } else out.push(s);
  }
  if (out.length === 0 || isRef(out[out.length - 1])) out.push({ t: "" });
  return out;
}

/** 글 칸 하나를 바꾼다(편집 칸 순서 = padSegments의 자리). */
export function replaceTextPiece(
  text: readonly Segment[],
  piece: number,
  value: string,
): Segment[] {
  const padded = padSegments(text);
  if (piece % 2 !== 0 || piece >= padded.length) return normalizeSegments(text);
  padded[piece] = { t: value };
  return normalizeSegments(padded);
}

/** 글 칸 `piece`의 `caret` 자리에 참조를 끼운다(칸 밖이면 끝에). */
export function insertRef(
  text: readonly Segment[],
  ref: RefSegment,
  at?: { piece: number; caret: number },
): Segment[] {
  const padded = padSegments(text);
  const piece =
    at && at.piece % 2 === 0 && at.piece < padded.length
      ? at.piece
      : padded.length - 1;
  const t = (padded[piece] as { t: string }).t;
  const caret = Math.max(0, Math.min(at?.caret ?? t.length, t.length));
  padded.splice(
    piece,
    1,
    { t: t.slice(0, caret) },
    { ...ref },
    { t: t.slice(caret) },
  );
  return normalizeSegments(padded);
}

/** 참조 칩(padSegments의 홀수 자리) 하나를 뺀다. */
export function removeRefPiece(
  text: readonly Segment[],
  piece: number,
): Segment[] {
  const padded = padSegments(text);
  if (piece % 2 !== 1 || piece >= padded.length) return normalizeSegments(text);
  padded.splice(piece, 1);
  return normalizeSegments(padded);
}

export function setRefStyle(
  text: readonly Segment[],
  piece: number,
  style: RefStyle | undefined,
): Segment[] {
  const padded = padSegments(text);
  const s = padded[piece];
  if (!s || !isRef(s)) return normalizeSegments(text);
  padded[piece] = style ? { ref: s.ref, style } : { ref: s.ref };
  return normalizeSegments(padded);
}

// ---- 문서 맥락(초안 + 다른 문서) ------------------------------------------------------

export interface DocumentSource {
  documentId: string;
  title: string;
  body: CharterNode[];
  addenda: AddendumBlock[];
}

export interface DraftSource {
  documentId: string;
  /** 새 세칙이면 그 제목, 기존 문서면 null */
  newTitle: string | null;
  body: CharterNode[];
  addendum: CharterNode[];
}

export interface DraftContext {
  documentId: string;
  title: string;
  body: CharterNode[];
  /** 바탕 판의 부칙 + 이 초안의 부칙(있으면 마지막 묶음) */
  addenda: AddendumBlock[];
  /** 다른 문서(다른 초안 또는 최신 판)의 노드 */
  external: Map<string, ExternalTarget>;
}

/** 초안의 부칙 묶음을 나타내는 자리 id(저장되지 않는다). */
export const DRAFT_ADDENDUM_ID = "draft";

/**
 * 공포 뒤의 모습: 초안이 있는 문서는 초안, 없는 문서는 최신 판. 서버의
 * draftRefProblems(services/charter.ts)와 같은 규칙이다(테스트가 대조한다).
 */
export function draftContexts(
  drafts: readonly DraftSource[],
  latest: readonly DocumentSource[],
): DraftContext[] {
  const finals = new Map<
    string,
    { title: string; body: CharterNode[]; addenda: AddendumBlock[] }
  >();
  for (const d of latest)
    finals.set(d.documentId, {
      title: d.title,
      body: d.body,
      addenda: d.addenda,
    });
  for (const draft of drafts) {
    const base = finals.get(draft.documentId);
    finals.set(draft.documentId, {
      title: draft.newTitle ?? base?.title ?? "",
      body: draft.body,
      addenda: [
        ...(base?.addenda ?? []),
        ...(draft.addendum.length
          ? [{ amendmentId: DRAFT_ADDENDUM_ID, nodes: draft.addendum }]
          : []),
      ],
    });
  }
  return drafts.map((draft) => {
    const external = new Map<string, ExternalTarget>();
    for (const [id, f] of finals)
      if (id !== draft.documentId)
        for (const [nodeId, target] of externalTargets(
          id,
          f.title,
          f.body,
          f.addenda,
        ))
          external.set(nodeId, target);
    const own = finals.get(draft.documentId)!;
    return { documentId: draft.documentId, ...own, external };
  });
}

// ---- 참조 선택기 -------------------------------------------------------------------

export interface RefTarget {
  id: string;
  /** 다른 문서면 그 문서 id, 같은 문서면 null */
  documentId: string | null;
  kind: NodeKind;
  /** 지금 초안 번호로 만든 참조 글자: "제16조", "입회 세칙 제2조" */
  label: string;
  /** 고르기 쉽게: 조 제목 또는 글 앞부분 */
  hint: string;
  /** 이 대상에 쓸 수 있는 표기(첫 번째가 기본) */
  styles: (RefStyle | null)[];
}

const excerpt = (s: string, max = 40) =>
  s.length > max ? `${s.slice(0, max)}…` : s;

/**
 * 참조로 고를 수 있는 노드: 같은 문서(본문과 부칙)와 다른 문서. 번호 없는 호(-)는
 * 가리킬 이름이 없어 뺀다. 순서는 문서 안의 순서.
 */
export function refTargets(ctx: DraftContext): RefTarget[] {
  const local = indexDocument(ctx.body, ctx.addenda);
  const refCtx = { local, external: ctx.external };
  const out: RefTarget[] = [];
  const push = (info: NodeInfo, documentId: string | null, prefix: string) => {
    const label = refLabel(info);
    if (label === null) return;
    const node = info.node;
    out.push({
      id: node.id,
      documentId,
      kind: node.kind,
      label: `${prefix}${label}`,
      hint: node.title ?? excerpt(renderSegments(node.text, refCtx)),
      styles: node.kind === "paragraph" ? [null, "paragraph"] : [null],
    });
  };
  for (const info of local.values()) push(info, null, "");
  for (const ext of ctx.external.values())
    push(ext.info, ext.documentId, `${ext.documentTitle} `);
  return out;
}

/** 선택기가 끼우는 참조 조각. 기본 표기(null)이면 style을 두지 않는다. */
export function refSegmentFor(
  target: Pick<RefTarget, "id">,
  style: RefStyle | null = null,
): RefSegment {
  return style ? { ref: target.id, style } : { ref: target.id };
}

// ---- 모양 문제를 노드에 붙이기 -------------------------------------------------------

export interface NodeProblems {
  /** 노드 id → 그 노드의 문제(경로 앞부분을 뗀 문구) */
  byNode: Map<string, string[]>;
  /** 특정 노드에 붙지 않는 문제 */
  general: string[];
}

const PATH =
  /^(body|addenda\[0\])((?:\[\d+\]|\.children\[\d+\])*)(?:\.text\[\d+\])?: (.*)$/;

/**
 * treeProblems의 문구("body[0].children[1]: 글이 비었다")를 노드에 붙인다 —
 * 편집기가 문제를 그 노드 옆에 보인다.
 */
export function problemsByNode(
  body: readonly CharterNode[],
  addendum: readonly CharterNode[],
): NodeProblems {
  const byNode = new Map<string, string[]>();
  const general: string[] = [];
  for (const problem of treeProblems(body, [addendum])) {
    const m = PATH.exec(problem);
    if (!m || m[2] === "") {
      general.push(problem);
      continue;
    }
    let list: readonly CharterNode[] = m[1] === "body" ? body : addendum;
    let node: CharterNode | undefined;
    for (const step of m[2].matchAll(/\[(\d+)\]/g)) {
      node = list[Number(step[1])];
      if (!node) break;
      list = node.children;
    }
    if (!node) {
      general.push(problem);
      continue;
    }
    const messages = byNode.get(node.id) ?? [];
    messages.push(m[3]);
    byNode.set(node.id, messages);
  }
  return { byNode, general };
}

// ---- 표시 이름 ---------------------------------------------------------------------

export const AMENDMENT_KIND_LABEL = {
  enactment: "제정",
  partial: "일부개정",
  full: "전부개정",
} as const;

export const AMENDMENT_PROPOSER_LABEL = {
  "executive-meeting": "임원진 회의",
  "special-committee": "특별위원회",
} as const;

export const AMENDMENT_STATUS_LABEL = {
  draft: "초안",
  promulgated: "공포",
  withdrawn: "철회",
} as const;
