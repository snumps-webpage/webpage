import type { AddendumBlock, CharterNode, NodeKind } from "./types.ts";

/**
 * 위치에서 번호를 계산한다(저장하지 않는다).
 *   장·조   문서 전체에서 순서대로 (장이 바뀌어도 조 번호는 이어진다)
 *   항      조마다 ①②…
 *   호      항(또는 항 없는 조)마다 1. 2.… — 번호 없는 호(-)는 세지 않는다
 *   목      호마다 가. 나.…
 *   부칙    묶음마다 제1조부터
 */

const CIRCLED_1_20 = 0x2460; // ①
const CIRCLED_21_35 = 0x3251; // ㉑
const CIRCLED_36_50 = 0x32b1; // ㊱

/** 1 → ①, 21 → ㉑, 36 → ㊱. 1..50 밖이면 오류. */
export function circled(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 50)
    throw new RangeError(`항 번호 ${n}은 ①…㊿ 밖이다`);
  if (n <= 20) return String.fromCodePoint(CIRCLED_1_20 + n - 1);
  if (n <= 35) return String.fromCodePoint(CIRCLED_21_35 + n - 21);
  return String.fromCodePoint(CIRCLED_36_50 + n - 36);
}

/** 원문자 → 번호. 원문자가 아니면 null. */
export function uncircled(label: string): number | null {
  const cp = label.codePointAt(0);
  if (cp === undefined || [...label].length !== 1) return null;
  if (cp >= CIRCLED_1_20 && cp < CIRCLED_1_20 + 20)
    return cp - CIRCLED_1_20 + 1;
  if (cp >= CIRCLED_21_35 && cp < CIRCLED_21_35 + 15)
    return cp - CIRCLED_21_35 + 21;
  if (cp >= CIRCLED_36_50 && cp < CIRCLED_36_50 + 15)
    return cp - CIRCLED_36_50 + 36;
  return null;
}

export const SUBITEM_LETTERS = [
  ..."가나다라마바사아자차카타파하",
] as readonly string[];

export interface NodeInfo {
  node: CharterNode;
  kind: NodeKind;
  parentId: string | null;
  /** 이 노드가 속한(또는 그 자신인) 조의 id. 장이면 null. */
  articleId: string | null;
  /** 부칙 묶음 번호(0부터). 본문이면 null. */
  addendumBlock: number | null;
  chapterNo: number | null;
  articleNo: number | null;
  paragraphNo: number | null;
  /** 번호 없는 호는 null */
  itemNo: number | null;
  subitemNo: number | null;
  /** 이 노드 자체의 번호 표시: "제3장", "제5조", "②", "4.", "-", "나." */
  label: string;
  /** 형제 안의 위치(0부터) */
  position: number;
  /** 문서 안의 전위 순서(본문 먼저, 그다음 부칙) */
  order: number;
}

/** 문서 하나(본문 + 부칙)의 id → 위치 정보. */
export type NodeIndex = ReadonlyMap<string, NodeInfo>;

export function indexDocument(
  body: readonly CharterNode[],
  addenda: readonly AddendumBlock[] = [],
): Map<string, NodeInfo> {
  const index = new Map<string, NodeInfo>();
  let order = 0;
  let chapterNo = 0;
  let articleNo = 0;

  type Ctx = Omit<NodeInfo, "node" | "kind" | "label" | "position" | "order">;
  const visit = (nodes: readonly CharterNode[], ctx: Ctx) => {
    let paragraph = 0;
    let item = 0;
    let subitem = 0;
    nodes.forEach((node, position) => {
      const next: Ctx = { ...ctx };
      let label: string;
      switch (node.kind) {
        case "chapter":
          chapterNo += 1;
          next.chapterNo = chapterNo;
          label = `제${chapterNo}장`;
          break;
        case "article":
          articleNo += 1;
          next.articleNo = articleNo;
          next.articleId = node.id;
          next.paragraphNo = null;
          next.itemNo = null;
          next.subitemNo = null;
          label = `제${articleNo}조`;
          break;
        case "paragraph":
          paragraph += 1;
          next.paragraphNo = paragraph;
          label = circled(paragraph);
          break;
        case "item":
          if (node.unnumbered) {
            next.itemNo = null;
            label = "-";
          } else {
            item += 1;
            next.itemNo = item;
            label = `${item}.`;
          }
          break;
        case "subitem": {
          subitem += 1;
          next.subitemNo = subitem;
          const letter = SUBITEM_LETTERS[subitem - 1];
          if (!letter)
            throw new RangeError(`목 번호 ${subitem}은 가…하 밖이다`);
          label = `${letter}.`;
          break;
        }
      }
      index.set(node.id, {
        ...next,
        node,
        kind: node.kind,
        label,
        position,
        order: order++,
      });
      visit(node.children, { ...next, parentId: node.id });
    });
  };

  const root: Ctx = {
    parentId: null,
    articleId: null,
    addendumBlock: null,
    chapterNo: null,
    articleNo: null,
    paragraphNo: null,
    itemNo: null,
    subitemNo: null,
  };
  visit(body, root);
  addenda.forEach((block, b) => {
    articleNo = 0;
    visit(block.nodes, { ...root, addendumBlock: b });
  });
  return index;
}

/** "제5조", "부칙 제1조" — 조 노드의 앵커·표시용 이름. */
export function articleName(info: NodeInfo): string {
  if (info.articleNo === null) throw new Error("조가 아니다");
  return `${info.addendumBlock === null ? "" : "부칙 "}제${info.articleNo}조`;
}
