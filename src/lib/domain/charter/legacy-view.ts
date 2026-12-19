import { indexDocument } from "./numbering.ts";
import { renderSegments, type RefContext } from "./refs.ts";
import type { AddendumBlock, CharterNode } from "./types.ts";

/**
 * 트리 → 지금 공개 페이지가 쓰는 모양(`routes/(public)/about/charter/charter-text.ts`의
 * CharterChapter·CharterArticle). 이관이 원문과 글자까지 같은지 대조하는 데 쓰고,
 * 공개 화면을 DB로 옮기는 동안 다리로 쓸 수 있다. 목(subitem)은 그 모양에 자리가
 * 없어 오류다.
 */

export interface LegacyClause {
  label?: string;
  text: string;
  items?: string[];
  ordered?: boolean;
}
export interface LegacyArticle {
  no: number;
  title: string;
  clauses: LegacyClause[];
}
export interface LegacyChapter {
  no: number;
  title: string;
  articles: LegacyArticle[];
}

export function toLegacyView(
  body: readonly CharterNode[],
  addenda: readonly AddendumBlock[] = [],
): { chapters: LegacyChapter[]; addenda: LegacyArticle[] } {
  const ctx: RefContext = { local: indexDocument(body, addenda) };
  const info = (n: CharterNode) => ctx.local.get(n.id)!;
  const text = (n: CharterNode) => renderSegments(n.text, ctx);
  const withItems = (clause: LegacyClause, items: readonly CharterNode[]) => {
    if (items.length === 0) return clause;
    for (const it of items)
      if (it.children.length > 0)
        throw new Error(`${it.id}: 목은 옛 모양으로 옮길 수 없다`);
    return {
      ...clause,
      items: items.map(text),
      ordered: !items[0].unnumbered,
    };
  };
  const article = (a: CharterNode): LegacyArticle => {
    const paragraphs = a.children.filter((c) => c.kind === "paragraph");
    return {
      no: info(a).articleNo!,
      title: a.title!,
      clauses:
        paragraphs.length > 0
          ? paragraphs.map((p) =>
              withItems({ label: info(p).label, text: text(p) }, p.children),
            )
          : [withItems({ text: text(a) }, a.children)],
    };
  };
  if (body.some((n) => n.kind !== "chapter"))
    throw new Error("장이 없는 문서는 옛 모양으로 옮길 수 없다");
  return {
    chapters: body.map((c) => ({
      no: info(c).chapterNo!,
      title: c.title!,
      articles: c.children.map(article),
    })),
    addenda: addenda.flatMap((b) => b.nodes.map(article)),
  };
}
