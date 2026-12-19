import { indexDocument, type NodeIndex, type NodeInfo } from "./numbering.ts";
import {
  renderSegments,
  type ExternalTarget,
  type RefContext,
} from "./refs.ts";
import { walk } from "./structure.ts";
import type { AddendumBlock, CharterNode, NodeKind } from "./types.ts";

/**
 * 두 본문의 구조 비교 — 신구조문대비표의 재료. 노드는 id로 짝짓는다(번호나
 * 글이 같아서가 아니라 같은 조문이라서). 부칙은 비교하지 않는다(개정안마다
 * 따로 보인다); 다만 참조 표시를 위해 색인에는 넣는다.
 */

export interface DocumentText {
  body: readonly CharterNode[];
  addenda?: readonly AddendumBlock[];
}

export interface NodeView {
  kind: NodeKind;
  /** 이 노드의 번호 표시: "제5조", "②", "4." */
  label: string;
  /** 조까지 이어 붙인 위치: "제17조 ③ 4." (장은 "제4장") */
  citation: string;
  title: string | null;
  /** 그 판의 번호로 참조를 푼 평문 */
  text: string;
  parentId: string | null;
}

export interface DiffRow {
  id: string;
  /** 이 노드가 속한 조(개정 후 기준, 삭제됐으면 개정 전). 장이면 null */
  articleId: string | null;
  status: "added" | "removed" | "kept";
  /** 부모가 바뀌었거나 남은 형제들 사이의 순서가 바뀌었다 */
  moved: boolean;
  /** 번호 표시가 바뀌었다(앞에 조가 신설돼 밀린 경우 등) */
  renumbered: boolean;
  /** 종류가 바뀌었거나 호의 번호 표시(번호 있음 ↔ "-")가 바뀌었다 */
  kindChanged: boolean;
  titleChanged: boolean;
  /** 보이는 글이 바뀌었다 — 참조 대상의 번호만 바뀐 경우도 포함 */
  textChanged: boolean;
  /** 저장된 글이 바뀌었다 — 참조는 대상 id로 비교(번호 밀림은 제외) */
  contentChanged: boolean;
  /**
   * 대비표에 실을 변경: 신설·삭제·이동·종류·제목·보이는 글. 번호만 바뀐 것,
   * 보이는 글은 같고 참조 대상만 바뀐 것(contentChanged만)은 false.
   */
  changed: boolean;
  old: NodeView | null;
  new: NodeView | null;
}

function citationOf(info: NodeInfo, index: NodeIndex): string {
  const parts: string[] = [];
  let cur: NodeInfo | undefined = info;
  while (cur) {
    parts.unshift(
      cur.kind === "article" && cur.addendumBlock !== null
        ? `부칙 ${cur.label}`
        : cur.label,
    );
    if (cur.kind === "article" || cur.kind === "chapter") break;
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return parts.join(" ");
}

function view(info: NodeInfo, ctx: RefContext): NodeView {
  return {
    kind: info.kind,
    label: info.label,
    citation: citationOf(info, ctx.local),
    title: info.node.title ?? null,
    text: renderSegments(info.node.text, ctx),
    parentId: info.parentId,
  };
}

/** 같은 부모 아래 남은 형제 중 앞선 것들의 id 목록(순서 비교용). */
function precedingKept(
  index: NodeIndex,
  info: NodeInfo,
  kept: (id: string) => boolean,
): string {
  const siblings =
    info.parentId === null
      ? [...index.values()].filter(
          (i) => i.parentId === null && i.addendumBlock === info.addendumBlock,
        )
      : index.get(info.parentId)!.node.children.map((c) => index.get(c.id)!);
  return siblings
    .slice(0, info.position)
    .map((s) => s.node.id)
    .filter(kept)
    .join(",");
}

export function diffDocuments(
  before: DocumentText,
  after: DocumentText,
  external?: {
    before?: ReadonlyMap<string, ExternalTarget>;
    after?: ReadonlyMap<string, ExternalTarget>;
  },
): DiffRow[] {
  const oldIndex = indexDocument(before.body, before.addenda ?? []);
  const newIndex = indexDocument(after.body, after.addenda ?? []);
  const oldCtx: RefContext = { local: oldIndex, external: external?.before };
  const newCtx: RefContext = { local: newIndex, external: external?.after };
  const oldIds = [...walk(before.body)].map((n) => n.id);
  const newIds = [...walk(after.body)].map((n) => n.id);
  const inOld = new Set(oldIds);
  const inNew = new Set(newIds);
  const kept = (id: string) => inOld.has(id) && inNew.has(id);

  const row = (id: string): DiffRow => {
    const o = inOld.has(id) ? oldIndex.get(id)! : null;
    const n = inNew.has(id) ? newIndex.get(id)! : null;
    const ov = o && view(o, oldCtx);
    const nv = n && view(n, newCtx);
    const status = o && n ? "kept" : n ? "added" : "removed";
    const both = o !== null && n !== null;
    const moved =
      both &&
      (o.parentId !== n.parentId ||
        precedingKept(oldIndex, o, kept) !== precedingKept(newIndex, n, kept));
    const kindChanged =
      both && (o.kind !== n.kind || !o.node.unnumbered !== !n.node.unnumbered);
    const titleChanged = both && ov!.title !== nv!.title;
    const textChanged = both && ov!.text !== nv!.text;
    const contentChanged =
      both && JSON.stringify(o.node.text) !== JSON.stringify(n.node.text);
    return {
      id,
      articleId: (n ?? o)!.articleId,
      status,
      moved,
      renumbered: both && ov!.citation !== nv!.citation,
      kindChanged,
      titleChanged,
      textChanged,
      contentChanged,
      changed:
        status !== "kept" ||
        moved ||
        kindChanged ||
        titleChanged ||
        textChanged,
      old: ov,
      new: nv,
    };
  };

  // 삭제된 노드는 개정 전 순서에서 바로 앞의 남은 노드 뒤에 둔다.
  const removedAfter = new Map<string | null, string[]>();
  let anchor: string | null = null;
  for (const id of oldIds) {
    if (inNew.has(id)) {
      anchor = id;
      continue;
    }
    const list = removedAfter.get(anchor) ?? [];
    list.push(id);
    removedAfter.set(anchor, list);
  }
  const rows: DiffRow[] = (removedAfter.get(null) ?? []).map(row);
  for (const id of newIds) {
    rows.push(row(id));
    for (const r of removedAfter.get(id) ?? []) rows.push(row(r));
  }
  return rows;
}
