import {
  CHARTER_LIMITS as L,
  NODE_ID_PATTERN,
  isRef,
  type AddendumBlock,
  type CharterNode,
  type NodeKind,
  type Segment,
} from "./types.ts";

/**
 * 본문 트리의 모양 규칙. 저장 스키마(zod)가 이것으로 거부하므로 깨진 트리는
 * 쓰는 순간 실패한다. 참조 대상이 있는지는 여기서 보지 않는다(refs.ts) —
 * 초안은 어긋난 참조를 품은 채 저장될 수 있고, 공포가 막는다.
 *
 *   본문 맨 위      장만, 또는 (장이 없는 세칙) 조만
 *   장 → 조         장은 제목이 있고 본문 글이 없다
 *   조 → 항 | 호    항이 있으면 조의 글은 비운다(항이 없는 조는 글을 조에 둔다)
 *   항 → 호, 호 → 목, 목은 자식이 없다
 *   부칙 묶음       조만
 */

const CHILD_KINDS: Record<NodeKind, readonly NodeKind[]> = {
  chapter: ["article"],
  article: ["paragraph", "item"],
  paragraph: ["item"],
  item: ["subitem"],
  subitem: [],
};

const COUNT_LIMIT: Partial<Record<NodeKind, number>> = {
  paragraph: L.paragraphs,
  item: L.items,
  subitem: L.subitems,
};

export function segmentProblems(text: Segment[], where: string): string[] {
  const out: string[] = [];
  if (text.length > L.segmentsPerText)
    out.push(`${where}: 글 조각이 ${L.segmentsPerText}개를 넘는다`);
  text.forEach((s, i) => {
    if (isRef(s)) return;
    if (s.t.length === 0) out.push(`${where}.text[${i}]: 빈 글 조각`);
    if (s.t.length > L.segmentText)
      out.push(`${where}.text[${i}]: ${L.segmentText}자를 넘는다`);
    const prev = text[i - 1];
    if (prev && !isRef(prev))
      out.push(`${where}.text[${i}]: 글 조각이 이어져 있다(하나로 합칠 것)`);
  });
  return out;
}

/** 이어진 글 조각을 합치고 빈 조각을 뺀다 — 편집기가 저장 전에 부른다. */
export function normalizeSegments(text: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of text) {
    if (isRef(s)) {
      out.push(s.style ? { ref: s.ref, style: s.style } : { ref: s.ref });
      continue;
    }
    if (s.t === "") continue;
    const last = out[out.length - 1];
    if (last && !isRef(last)) out[out.length - 1] = { t: last.t + s.t };
    else out.push({ t: s.t });
  }
  return out;
}

function nodeProblems(
  node: CharterNode,
  where: string,
  seen: Set<string>,
  count: { nodes: number },
): string[] {
  const out: string[] = [];
  count.nodes += 1;
  if (
    !NODE_ID_PATTERN.test(node.id) ||
    node.id.length === 0 ||
    node.id.length > L.nodeIdMax
  )
    out.push(`${where}: id 형식이 맞지 않는다`);
  if (seen.has(node.id)) out.push(`${where}: id ${node.id}가 겹친다`);
  seen.add(node.id);

  const titled = node.kind === "chapter" || node.kind === "article";
  if (titled) {
    const t = node.title ?? "";
    if (t.trim() === "" || t !== t.trim() || t.length > L.title)
      out.push(`${where}: 제목이 비었거나 앞뒤 공백이 있거나 너무 길다`);
  } else if (node.title !== undefined) {
    out.push(`${where}: ${node.kind}에는 제목이 없다`);
  }
  if (node.unnumbered !== undefined && node.kind !== "item")
    out.push(`${where}: 번호 없음 표시는 호에만 쓴다`);

  out.push(...segmentProblems(node.text, where));
  if (node.kind === "chapter" && node.text.length > 0)
    out.push(`${where}: 장에는 본문 글이 없다`);
  if (
    (node.kind === "paragraph" ||
      node.kind === "item" ||
      node.kind === "subitem") &&
    node.text.length === 0
  )
    out.push(`${where}: 글이 비었다`);

  const allowed = CHILD_KINDS[node.kind];
  const kinds = new Set(node.children.map((c) => c.kind));
  for (const k of kinds)
    if (!allowed.includes(k))
      out.push(`${where}: ${node.kind} 아래에 ${k}를 둘 수 없다`);
  if (kinds.size > 1) out.push(`${where}: 자식의 종류가 섞였다`);
  if (node.kind === "article") {
    if (kinds.has("paragraph") && node.text.length > 0)
      out.push(`${where}: 항이 있는 조는 조에 글을 두지 않는다`);
    if (node.text.length === 0 && node.children.length === 0)
      out.push(`${where}: 조가 비었다`);
  }
  const childKind = node.children[0]?.kind;
  const limit = childKind ? COUNT_LIMIT[childKind] : undefined;
  if (limit !== undefined && node.children.length > limit)
    out.push(`${where}: ${childKind}가 ${limit}개를 넘는다`);
  if (childKind === "item") {
    const marks = new Set(node.children.map((c) => c.unnumbered === true));
    if (marks.size > 1) out.push(`${where}: 번호 있는 호와 없는 호가 섞였다`);
  }

  node.children.forEach((c, i) =>
    out.push(...nodeProblems(c, `${where}.children[${i}]`, seen, count)),
  );
  return out;
}

/**
 * 문서 하나(본문 + 부칙)의 모양 문제 목록. 빈 목록이면 통과다. 노드 id는
 * 본문과 부칙을 통틀어 겹치지 않아야 한다(참조가 id 하나로 대상을 찾는다).
 */
export function treeProblems(
  body: readonly CharterNode[],
  addenda: readonly (readonly CharterNode[])[] = [],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const count = { nodes: 0 };
  const top = new Set(body.map((n) => n.kind));
  if ([...top].some((k) => k !== "chapter" && k !== "article"))
    out.push("body: 맨 위에는 장이나 조만 둔다");
  if (top.size > 1) out.push("body: 장과 조가 섞였다");
  if (top.has("chapter") && body.length > L.chapters)
    out.push(`body: 장이 ${L.chapters}개를 넘는다`);
  body.forEach((n, i) =>
    out.push(...nodeProblems(n, `body[${i}]`, seen, count)),
  );
  if (addenda.length > L.addendumBlocks)
    out.push(`addenda: 부칙 묶음이 ${L.addendumBlocks}개를 넘는다`);
  addenda.forEach((nodes, b) =>
    nodes.forEach((n, i) => {
      const where = `addenda[${b}][${i}]`;
      if (n.kind !== "article") out.push(`${where}: 부칙에는 조만 둔다`);
      out.push(...nodeProblems(n, where, seen, count));
    }),
  );
  let articles = 0;
  for (const n of walk(body)) if (n.kind === "article") articles += 1;
  if (articles > L.articles) out.push(`body: 조가 ${L.articles}개를 넘는다`);
  if (count.nodes > L.nodes) out.push(`노드가 ${L.nodes}개를 넘는다`);
  return out;
}

/** 전위 순회(부모 먼저). */
export function* walk(nodes: readonly CharterNode[]): Generator<CharterNode> {
  for (const n of nodes) {
    yield n;
    yield* walk(n.children);
  }
}

export const addendumNodes = (blocks: readonly AddendumBlock[]) =>
  blocks.map((b) => b.nodes);
