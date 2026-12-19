import { describe, expect, it } from "vitest";
import {
  indexDocument,
  renderSegments,
  treeProblems,
  type CharterNode,
} from "$lib/domain/charter";
import {
  addChild,
  addSiblingAfter,
  addTop,
  canIndent,
  canMove,
  canOutdent,
  childKinds,
  draftContexts,
  indentNode,
  insertRef,
  moveNode,
  outdentNode,
  padSegments,
  problemsByNode,
  refSegmentFor,
  refTargets,
  removeNode,
  removeRefPiece,
  replaceTextPiece,
  setRefStyle,
  setText,
  setTitle,
} from "./charter-editor";

const t = (s: string) => [{ t: s }];
const node = (
  id: string,
  kind: CharterNode["kind"],
  text: string,
  children: CharterNode[] = [],
  title?: string,
): CharterNode => ({
  id,
  kind,
  ...(title !== undefined ? { title } : {}),
  text: text ? t(text) : [],
  children,
});

/** 장 둘: 제1장(제1조 ①②, 제2조), 제2장(제3조 1. 2.) */
const tree = (): CharterNode[] => [
  node(
    "c1",
    "chapter",
    "",
    [
      node(
        "a1",
        "article",
        "",
        [node("p1", "paragraph", "첫 항"), node("p2", "paragraph", "둘째 항")],
        "목적",
      ),
      node("a2", "article", "제2조 글", [], "정의"),
    ],
    "총칙",
  ),
  node(
    "c2",
    "chapter",
    "",
    [
      node(
        "a3",
        "article",
        "다음과 같다",
        [node("i1", "item", "하나"), node("i2", "item", "둘")],
        "회원",
      ),
    ],
    "회원",
  ),
];

let n = 0;
const ids = () => `x${++n}`;
const labels = (body: CharterNode[]) =>
  [...indexDocument(body).values()].map((i) => `${i.node.id}:${i.label}`);

describe("tree edits", () => {
  it("adds children and siblings within the tree rules", () => {
    const base = tree();
    expect(childKinds(base[0])).toEqual(["article"]);
    expect(childKinds(base[0].children[1])).toEqual(["paragraph", "item"]);
    expect(addChild(base, "c1", "paragraph", ids)).toBeNull();
    expect(addChild(base, "a3", "paragraph", ids)).toBeNull(); // 호와 섞지 않는다

    const sib = addSiblingAfter(base, "a1", ids)!;
    expect(labels(sib.tree).slice(0, 6)).toEqual([
      "c1:제1장",
      "a1:제1조",
      "p1:①",
      "p2:②",
      `${sib.id}:제2조`,
      "a2:제3조",
    ]);
    expect(sib.tree[0].children[1]).toMatchObject({
      kind: "article",
      title: "",
      text: [],
    });
    expect(base[0].children).toHaveLength(2); // 입력은 그대로
  });

  it("moves the article text into ① when the first paragraph is added", () => {
    const out = addChild(tree(), "a2", "paragraph", ids)!;
    const a2 = out.tree[0].children[1];
    expect(a2.text).toEqual([]);
    expect(a2.children.map((c) => [c.kind, c.text])).toEqual([
      ["paragraph", t("제2조 글")],
      ["paragraph", []],
    ]);
    expect(treeProblems(out.tree).join()).toMatch(/글이 비었다/);
  });

  it("moves articles across chapter boundaries and refuses moves off the ends", () => {
    const base = tree();
    const down = moveNode(base, "a2", 1)!;
    expect(down[1].children.map((c) => c.id)).toEqual(["a2", "a3"]);
    expect(labels(down)).toContain("a2:제2조");
    const up = moveNode(base, "a3", -1)!;
    expect(up[0].children.map((c) => c.id)).toEqual(["a1", "a2", "a3"]);
    expect(moveNode(base, "c1", -1)).toBeNull();
    expect(moveNode(base, "p2", 1)).toBeNull();
    expect(moveNode(base, "p2", -1)![0].children[0].children[0].id).toBe("p2");
  });

  it("indents and outdents paragraphs, items and subitems", () => {
    // ② → ①의 1.
    const indented = indentNode(tree(), "p2")!;
    expect(indented[0].children[0].children).toMatchObject([
      { id: "p1", children: [{ id: "p2", kind: "item" }] },
    ]);
    expect(treeProblems(indented)).toEqual([]);
    expect(indentNode(tree(), "p1")).toBeNull(); // 앞 형제가 없다
    const back = outdentNode(indented, "p2")!;
    expect(back).toEqual(tree());

    const sub = indentNode(tree(), "i2")!;
    expect(sub[1].children[0].children[0].children).toMatchObject([
      { id: "i2", kind: "subitem" },
    ]);
    expect(outdentNode(sub, "i2")).toEqual(tree());
    expect(outdentNode(tree(), "i1")).toBeNull(); // 조 바로 아래 호
    expect(outdentNode(tree(), "a1")).toBeNull();
  });

  it("answers the button predicates without copying the tree", () => {
    const base = tree();
    const [c1, c2] = base;
    expect(canMove(c1.children, 1, 1, c1, base)).toBe(true); // 다음 장으로
    expect(canMove(c2.children, 0, 1, c2, base)).toBe(false);
    expect(canMove(base, 0, -1, null, null)).toBe(false);
    const [p1, p2] = c1.children[0].children;
    expect(canIndent(p2, p1)).toBe(true);
    expect(canIndent(p1, undefined)).toBe(false);
    expect(canIndent(c1.children[1], c1.children[0])).toBe(false); // 조
    expect(canOutdent(c2.children[0].children[0], c2.children[0])).toBe(false);
  });

  it("keeps unnumbered item lists unnumbered", () => {
    const base = tree();
    base[1].children[0].children.forEach((c) => (c.unnumbered = true));
    const added = addSiblingAfter(base, "i2", ids)!;
    expect(added.tree[1].children[0].children[2].unnumbered).toBe(true);
  });

  it("adds top-level nodes, removes and edits titles and text", () => {
    expect(addTop([], "article", "addendum", ids)!.tree).toMatchObject([
      { kind: "article", title: "" },
    ]);
    expect(addTop(tree(), "article", "body", ids)).toBeNull();
    const removed = removeNode(tree(), "a2")!;
    expect(labels(removed)).toContain("a3:제2조");
    const titled = setTitle(tree(), "a2", "새 제목");
    expect(titled[0].children[1].title).toBe("새 제목");
    const texted = setText(tree(), "p1", [{ t: "가" }, { t: "나" }, { t: "" }]);
    expect(texted[0].children[0].children[0].text).toEqual(t("가나"));
  });
});

describe("segment editing", () => {
  const text = [{ t: "제" }, { ref: "a2" }, { t: "에 따라" }];
  it("pads text around refs and edits a piece", () => {
    expect(padSegments([{ ref: "a2" }])).toEqual([
      { t: "" },
      { ref: "a2" },
      { t: "" },
    ]);
    expect(padSegments([])).toEqual([{ t: "" }]);
    expect(replaceTextPiece(text, 2, "에 의하여")).toEqual([
      { t: "제" },
      { ref: "a2" },
      { t: "에 의하여" },
    ]);
    expect(replaceTextPiece(text, 0, "")).toEqual([
      { ref: "a2" },
      { t: "에 따라" },
    ]);
  });

  it("inserts a ref at the caret and removes it again", () => {
    const base = t("회장은 따라 정한다");
    const inserted = insertRef(base, refSegmentFor({ id: "a3" }), {
      piece: 0,
      caret: 4,
    });
    expect(inserted).toEqual([
      { t: "회장은 " },
      { ref: "a3" },
      { t: "따라 정한다" },
    ]);
    expect(removeRefPiece(inserted, 1)).toEqual(t("회장은 따라 정한다"));
    expect(insertRef([], refSegmentFor({ id: "p1" }, "paragraph"))).toEqual([
      { ref: "p1", style: "paragraph" },
    ]);
    expect(setRefStyle(inserted, 1, "article")[1]).toEqual({
      ref: "a3",
      style: "article",
    });
  });
});

describe("ref picker", () => {
  it("lists targets with the draft's current numbering, local and external", () => {
    const body = addSiblingAfter(tree(), "a1", ids)!.tree; // 제2조 신설 → a2는 제3조
    const [ctx] = draftContexts(
      [{ documentId: "charter", newTitle: null, body, addendum: [] }],
      [
        { documentId: "charter", title: "회칙", body: tree(), addenda: [] },
        {
          documentId: "bylaw",
          title: "입회 세칙",
          body: [node("b1", "article", "세칙 글", [], "목적")],
          addenda: [],
        },
      ],
    );
    const targets = refTargets(ctx);
    expect(targets.find((x) => x.id === "a2")).toEqual({
      id: "a2",
      documentId: null,
      kind: "article",
      label: "제3조",
      hint: "정의",
      styles: [null],
    });
    expect(targets.find((x) => x.id === "p2")).toMatchObject({
      label: "제1조 2항",
      hint: "둘째 항",
      styles: [null, "paragraph"],
    });
    expect(targets.find((x) => x.id === "b1")).toMatchObject({
      documentId: "bylaw",
      label: "입회 세칙 제1조",
    });
    // 고른 참조는 지금 번호로 보인다
    const seg = refSegmentFor(targets.find((x) => x.id === "a2")!);
    expect(seg).toEqual({ ref: "a2" });
    const local = indexDocument(ctx.body, ctx.addenda);
    expect(
      renderSegments([{ t: "" }, seg, { t: "에 따라" }].slice(1), {
        local,
        external: ctx.external,
      }),
    ).toBe("제3조에 따라");
  });
});

describe("problemsByNode", () => {
  it("attaches shape problems to the node that has them", () => {
    const body = addChild(tree(), "a2", "paragraph", ids)!;
    const out = problemsByNode(body.tree, [node("ad1", "article", "", [], "")]);
    expect(out.byNode.get(body.id)).toEqual(["글이 비었다"]);
    expect(out.byNode.get("ad1")).toEqual([
      "제목이 비었거나 앞뒤 공백이 있거나 너무 길다",
      "조가 비었다",
    ]);
    expect(out.general).toEqual([]);
  });
});
