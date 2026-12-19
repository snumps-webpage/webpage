import type { AddendumBlock, CharterNode } from "./types.ts";

/**
 * 판 고르기. 판은 공포 뒤 고치지 않으므로 순서는 날짜로 정한다:
 * 시행일, 공포일 순(모르는 날짜 = null은 가장 앞 — 이관한 옛 판), 같으면
 * 저장된 순서(만든 순서). 현행본은 시행일이 오늘 이전인 판 중 마지막이고,
 * 그보다 뒤인 판은 "시행 예정"이다.
 */

export interface EditionLike {
  id: string;
  amendmentId: string | null;
  promulgatedAt: string | null;
  effectiveAt: string | null;
  body: CharterNode[];
  addenda: AddendumBlock[];
}

type Dated = Pick<EditionLike, "promulgatedAt" | "effectiveAt">;

const key = (e: Dated) => [e.effectiveAt ?? "", e.promulgatedAt ?? ""] as const;

/** 오래된 판부터. 같은 키는 입력 순서를 지킨다. */
export function orderEditions<E extends Dated>(editions: readonly E[]): E[] {
  return editions
    .map((e, i) => ({ e, i, k: key(e) }))
    .sort(
      (a, b) =>
        a.k[0].localeCompare(b.k[0]) ||
        a.k[1].localeCompare(b.k[1]) ||
        a.i - b.i,
    )
    .map((x) => x.e);
}

export interface EditionSelection<E> {
  /** 오래된 판부터 전부 */
  ordered: E[];
  /** 오늘 시행 중인 판. 아직 시행된 판이 없으면 null */
  current: E | null;
  /** 공포됐지만 시행일이 오늘 뒤인 판(시행일 순) */
  scheduled: E[];
}

/**
 * 문서 하나의 판들에서 현행본과 시행 예정 판을 고른다.
 * `today`는 KST 날짜 "YYYY-MM-DD"(시행일과 같은 꼴)다.
 */
export function selectEditions<E extends Dated>(
  editions: readonly E[],
  today: string,
): EditionSelection<E> {
  const ordered = orderEditions(editions);
  const inEffect = ordered.filter(
    (e) => e.effectiveAt === null || e.effectiveAt <= today,
  );
  return {
    ordered,
    current: inEffect[inEffect.length - 1] ?? null,
    scheduled: ordered.filter(
      (e) => e.effectiveAt !== null && e.effectiveAt > today,
    ),
  };
}

/** 가장 최근에 공포된 판 — 새 초안의 바탕(시행 예정 판도 포함). */
export function latestEdition<E extends Dated>(
  editions: readonly E[],
): E | null {
  const ordered = orderEditions(editions);
  return ordered[ordered.length - 1] ?? null;
}
