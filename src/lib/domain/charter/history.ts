import { diffDocuments, type DiffRow } from "./diff.ts";
import { orderEditions, type EditionLike } from "./editions.ts";
import { indexDocument } from "./numbering.ts";

/**
 * 조문별 개정 이력: 판을 차례로 비교해 조(그 아래 항·호·목 포함)가 바뀐 판만
 * 남긴다. 공개 화면의 "개정 2026-12-19" 표시와 조문 이력 링크의 재료다.
 */

export interface ArticleChange {
  editionId: string;
  /** 이 판을 만든 개정안. 이관한 최초 판이면 null */
  amendmentId: string | null;
  /**
   * initial      비교할 앞 판이 없다(첫 판에 이미 있었다)
   * added        이 판에서 신설
   * removed      이 판에서 삭제
   * changed      조나 그 아래 노드의 제목·글·구성·위치가 바뀌었다
   * renumbered   번호만 바뀌었다(앞 조문의 신설·삭제로 밀림)
   */
  change: "initial" | "added" | "removed" | "changed" | "renumbered";
  /** 이 판에서의 조 번호("제5조"). 삭제면 직전 판의 번호 */
  label: string;
  title: string | null;
}

function classify(rows: DiffRow[], articleId: string) {
  const own = rows.find((r) => r.id === articleId);
  const sub = rows.filter((r) => r.articleId === articleId);
  if (!own) return null;
  if (own.status === "added") return "added" as const;
  if (own.status === "removed") return "removed" as const;
  if (sub.some((r) => r.changed)) return "changed" as const;
  if (own.renumbered) return "renumbered" as const;
  return null;
}

/** 모든 조의 이력 — 조 id → 오래된 것부터의 변경 목록. */
export function articleHistories(
  editions: readonly EditionLike[],
): Map<string, ArticleChange[]> {
  const out = new Map<string, ArticleChange[]>();
  const push = (id: string, c: ArticleChange) =>
    out.set(id, [...(out.get(id) ?? []), c]);
  const ordered = orderEditions(editions);
  ordered.forEach((ed, i) => {
    const index = indexDocument(ed.body, ed.addenda);
    const base = { editionId: ed.id, amendmentId: ed.amendmentId };
    if (i === 0) {
      for (const info of index.values())
        if (info.kind === "article" && info.addendumBlock === null)
          push(info.node.id, {
            ...base,
            change: "initial",
            label: info.label,
            title: info.node.title ?? null,
          });
      return;
    }
    const prev = ordered[i - 1];
    const rows = diffDocuments(prev, ed);
    for (const r of rows) {
      const v = r.new ?? r.old!;
      if (v.kind !== "article") continue;
      const change = classify(rows, r.id);
      if (change)
        push(r.id, { ...base, change, label: v.label, title: v.title });
    }
  });
  return out;
}

export const articleHistory = (
  editions: readonly EditionLike[],
  articleId: string,
): ArticleChange[] => articleHistories(editions).get(articleId) ?? [];

/** 조가 마지막으로 바뀐 판(번호만 바뀐 것은 치지 않는다). 첫 판 그대로면 null. */
export function lastAmended(
  history: readonly ArticleChange[],
): ArticleChange | null {
  for (let i = history.length - 1; i >= 0; i--)
    if (history[i].change === "changed" || history[i].change === "added")
      return history[i];
  return null;
}
