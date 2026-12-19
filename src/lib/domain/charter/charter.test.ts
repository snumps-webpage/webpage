import { describe, expect, it } from "vitest";
import {
  articleHistories,
  articleHistory,
  circled,
  diffDocuments,
  documentRefProblems,
  externalTargets,
  indexDocument,
  lastAmended,
  normalizeSegments,
  orderEditions,
  refContext,
  renderSegments,
  resolveSegments,
  selectEditions,
  toLegacyView,
  treeProblems,
  uncircled,
  type CharterNode,
  type EditionLike,
  type Segment,
} from "./index";

// ---- 작은 트리 만들기 ------------------------------------------------------------

const t = (s: string): Segment => ({ t: s });
type Kids = CharterNode[];
const ch = (id: string, title: string, children: Kids): CharterNode => ({
  id,
  kind: "chapter",
  title,
  text: [],
  children,
});
const art = (
  id: string,
  title: string,
  text: Segment[],
  children: Kids = [],
): CharterNode => ({ id, kind: "article", title, text, children });
const para = (
  id: string,
  text: Segment[],
  children: Kids = [],
): CharterNode => ({
  id,
  kind: "paragraph",
  text,
  children,
});
const item = (
  id: string,
  text: Segment[],
  children: Kids = [],
): CharterNode => ({
  id,
  kind: "item",
  text,
  children,
});
const dash = (id: string, text: Segment[]): CharterNode => ({
  id,
  kind: "item",
  unnumbered: true,
  text,
  children: [],
});
const sub = (id: string, text: Segment[]): CharterNode => ({
  id,
  kind: "subitem",
  text,
  children: [],
});

/** 장 2개, 조 4개 — 개정 전 회칙의 축소판 */
const before = (): CharterNode[] => [
  ch("c1", "총칙", [
    art(
      "name",
      "명칭",
      [],
      [para("name1", [t("명칭은 수문연")]), para("name2", [t("영문 SNUMPS")])],
    ),
  ]),
  ch("c2", "선거", [
    art("vote", "투표권", [t("정회원에게")]),
    art(
      "elect",
      "당선",
      [],
      [
        para("elect1", [t("과반수")]),
        para(
          "elect2",
          [t("다음 각 호")],
          [
            item("e2i1", [t("동수")]),
            item("e2i2", [{ ref: "vote" }, t("에 따라 미달")]),
          ],
        ),
      ],
    ),
    art(
      "term",
      "임기",
      [],
      [
        para("term1", [t("6개월")]),
        para("term2", [
          { ref: "term1", style: "paragraph" },
          t("은 보궐에 준용"),
        ]),
      ],
    ),
  ]),
];

describe("numbering", () => {
  it("circles 1..50 and back", () => {
    expect([1, 2, 20, 21, 35, 36, 50].map(circled).join("")).toBe(
      "①②⑳㉑㉟㊱㊿",
    );
    for (let n = 1; n <= 50; n++) expect(uncircled(circled(n))).toBe(n);
    expect(uncircled("가")).toBeNull();
    expect(() => circled(51)).toThrow();
  });

  it("numbers chapters and articles across the document, paragraphs per article", () => {
    const idx = indexDocument(before());
    expect(idx.get("c2")!.label).toBe("제2장");
    expect(idx.get("vote")!.label).toBe("제2조"); // 장이 바뀌어도 조는 이어진다
    expect(idx.get("elect")!.label).toBe("제3조");
    expect(idx.get("elect2")!.label).toBe("②");
    expect(idx.get("e2i2")).toMatchObject({
      label: "2.",
      articleNo: 3,
      paragraphNo: 2,
      itemNo: 2,
      articleId: "elect",
      parentId: "elect2",
    });
  });

  it("skips unnumbered items and letters subitems", () => {
    const body = [
      art(
        "a",
        "가",
        [t("각 호")],
        [dash("d1", [t("하나")]), dash("d2", [t("둘")])],
      ),
      art(
        "b",
        "나",
        [t("각 호")],
        [item("i1", [t("x")], [sub("s1", [t("p")]), sub("s2", [t("q")])])],
      ),
    ];
    const idx = indexDocument(body);
    expect(idx.get("d2")).toMatchObject({ label: "-", itemNo: null });
    expect(idx.get("s2")).toMatchObject({ label: "나.", subitemNo: 2 });
  });

  it("restarts article numbers in each addendum block", () => {
    const idx = indexDocument(before(), [
      { amendmentId: "a1", nodes: [art("ad1", "시행일", [t("공포일")])] },
      {
        amendmentId: "a2",
        nodes: [art("ad2", "경과", [t("x")]), art("ad3", "y", [t("z")])],
      },
    ]);
    expect(idx.get("ad1")).toMatchObject({ articleNo: 1, addendumBlock: 0 });
    expect(idx.get("ad3")).toMatchObject({ articleNo: 2, addendumBlock: 1 });
  });
});

describe("structure", () => {
  it("accepts a well-formed tree", () => {
    expect(treeProblems(before())).toEqual([]);
  });

  it("names every broken rule", () => {
    const bad: CharterNode[] = [
      ch("c1", " 총칙", [
        art("a1", "x", [t("글")], [para("p1", [t("항")])]),
        art("a1", "y", []),
      ]),
      art("loose", "z", [t("a"), t("b")]),
    ];
    const problems = treeProblems(bad).join("\n");
    expect(problems).toMatch(/장과 조가 섞였다/);
    expect(problems).toMatch(/제목이 비었거나 앞뒤 공백/);
    expect(problems).toMatch(/항이 있는 조는 조에 글을 두지 않는다/);
    expect(problems).toMatch(/id a1가 겹친다/);
    expect(problems).toMatch(/조가 비었다/);
    expect(problems).toMatch(/글 조각이 이어져 있다/);
  });

  it("refuses wrong parent kinds, mixed item marks, and ids shared with the addendum", () => {
    const body = [
      art("a", "x", [t("각 호")], [item("i1", [t("1")]), dash("i2", [t("2")])]),
      art("b", "y", [], [sub("s", [t("목")])]),
    ];
    const problems = treeProblems(body, [[art("a", "부칙", [t("x")])]]).join(
      "\n",
    );
    expect(problems).toMatch(/번호 있는 호와 없는 호가 섞였다/);
    expect(problems).toMatch(/article 아래에 subitem/);
    expect(problems).toMatch(/id a가 겹친다/);
  });

  it("normalizes segments for the editor", () => {
    expect(
      normalizeSegments([t("가"), t(""), t("나"), { ref: "x" }, t("다")]),
    ).toEqual([t("가나"), { ref: "x" }, t("다")]);
  });
});

describe("refs", () => {
  it("renders each original style in the edition's own numbering", () => {
    const body = before();
    const ctx = refContext(body);
    const text = (id: string) =>
      renderSegments(indexDocument(body).get(id)!.node.text, ctx);
    expect(text("e2i2")).toBe("제2조에 따라 미달");
    expect(text("term2")).toBe("제1항은 보궐에 준용");
    expect(
      renderSegments(
        [
          { ref: "c2" },
          t(", "),
          { ref: "elect2", style: "article-paragraph" },
          t(", "),
          { ref: "e2i2" },
          t(", "),
          { ref: "vote", style: "article" },
        ],
        ctx,
      ),
    ).toBe("제2장, 제3조 2항, 제3조 2항 2호, 제2조");
  });

  it("follows a renumbered target", () => {
    const body = before();
    body[0].children.unshift(art("purpose", "목적", [t("새 조")]));
    const ctx = refContext(body);
    expect(renderSegments([{ ref: "vote" }], ctx)).toBe("제3조");
  });

  it("prefixes addendum and other-document targets", () => {
    const addenda = [
      { amendmentId: "a", nodes: [art("ad1", "경과", [t("x")])] },
    ];
    const charter = externalTargets("charter", "회칙", before());
    const ctx = refContext(
      [art("b1", "근거", [{ ref: "ad1" }, t(" · "), { ref: "vote" }])],
      addenda,
      charter,
    );
    const parts = resolveSegments(
      [{ ref: "ad1" }, t(" · "), { ref: "vote" }],
      ctx,
    );
    expect(parts.map((p) => p.text).join("")).toBe("부칙 제1조 · 회칙 제2조");
    expect(parts[2]).toMatchObject({
      kind: "ref",
      documentId: "charter",
      targetId: "vote",
    });
  });

  it("finds refs to missing nodes and styles that do not fit", () => {
    const body = before();
    body[1].children[0].text = [
      { ref: "gone" },
      t(" 참조"),
      { ref: "c2", style: "paragraph" },
    ];
    expect(documentRefProblems(body)).toEqual([
      { nodeId: "vote", targetId: "gone", problem: "missing" },
      { nodeId: "vote", targetId: "c2", problem: "style" },
    ]);
    expect(renderSegments(body[1].children[0].text, refContext(body))).toBe(
      "(없는 조문) 참조(없는 조문)",
    );
  });
});

// ---- 판 -------------------------------------------------------------------------

const edition = (
  id: string,
  body: CharterNode[],
  dates: { promulgatedAt?: string | null; effectiveAt?: string | null } = {},
  amendmentId: string | null = null,
): EditionLike => ({
  id,
  amendmentId,
  promulgatedAt: dates.promulgatedAt ?? null,
  effectiveAt: dates.effectiveAt ?? null,
  body,
  addenda: [],
});

describe("editions", () => {
  it("orders unknown dates first, then by effective and promulgation date, then stored order", () => {
    const eds = [
      edition("c", [], {
        promulgatedAt: "2027-01-01",
        effectiveAt: "2027-03-01",
      }),
      edition("b", [], {
        promulgatedAt: "2026-12-19",
        effectiveAt: "2026-12-19",
      }),
      edition("a1", []),
      edition("a2", []),
    ];
    expect(orderEditions(eds).map((e) => e.id)).toEqual(["a1", "a2", "b", "c"]);
  });

  it("picks the latest edition in effect today and lists scheduled ones", () => {
    const eds = [
      edition("old", []),
      edition("now", [], {
        promulgatedAt: "2026-12-19",
        effectiveAt: "2026-12-19",
      }),
      edition("later", [], {
        promulgatedAt: "2026-12-20",
        effectiveAt: "2027-03-01",
      }),
    ];
    const before = selectEditions(eds, "2026-12-18");
    expect(before.current?.id).toBe("old");
    expect(before.scheduled.map((e) => e.id)).toEqual(["now", "later"]);
    const today = selectEditions(eds, "2026-12-19");
    expect(today.current?.id).toBe("now");
    expect(today.scheduled.map((e) => e.id)).toEqual(["later"]);
    expect(selectEditions(eds, "2027-03-01").current?.id).toBe("later");
    expect(selectEditions([], "2027-03-01").current).toBeNull();
  });
});

// ---- 대비표·이력 -------------------------------------------------------------------

/** before()에서: 제1조 신설, 임기 ① 글 변경, 당선 ② 2호 삭제·1호 앞에 새 호, 투표권 → 장 이동 */
const after = (): CharterNode[] => {
  const b = before();
  b[0].children.unshift(art("purpose", "목적", [t("새 조")]));
  const [vote, elect, term] = b[1].children;
  term.children[0].text = [t("1년")];
  elect.children[1].children = [
    item("new", [t("새 호")]),
    elect.children[1].children[0],
  ];
  b[0].children.push(vote);
  b[1].children = [elect, term];
  return b;
};

describe("diffDocuments", () => {
  const rows = diffDocuments({ body: before() }, { body: after() });
  const row = (id: string) => rows.find((r) => r.id === id)!;

  it("matches nodes by id and flags each change", () => {
    expect(row("purpose")).toMatchObject({
      status: "added",
      changed: true,
      old: null,
    });
    expect(row("purpose").new).toMatchObject({
      label: "제1조",
      citation: "제1조",
      title: "목적",
    });
    expect(row("e2i2")).toMatchObject({
      status: "removed",
      changed: true,
      new: null,
    });
    expect(row("e2i2").old).toMatchObject({
      citation: "제3조 ② 2.",
      text: "제2조에 따라 미달",
    });
    expect(row("term1")).toMatchObject({
      status: "kept",
      textChanged: true,
      contentChanged: true,
      renumbered: true, // 제4조 ① → 제5조 ①
      moved: false,
    });
    expect(row("vote")).toMatchObject({
      moved: true,
      renumbered: true,
      textChanged: false,
    });
    expect(row("name")).toMatchObject({
      renumbered: true,
      moved: false,
      changed: false,
    });
    expect(row("e2i1")).toMatchObject({ renumbered: true, changed: false });
  });

  it("separates a ref that only follows renumbering from a content change", () => {
    const b = before();
    const a = before();
    a[0].children.unshift(art("purpose", "목적", [t("새 조")]));
    const r = diffDocuments({ body: b }, { body: a }).find(
      (x) => x.id === "e2i2",
    )!;
    // 제2조 → 제3조: 보이는 글은 바뀌었고, 저장된 참조(대상 id)는 그대로다
    expect(r).toMatchObject({
      textChanged: true,
      contentChanged: false,
      changed: true,
    });
    expect([r.old!.text, r.new!.text]).toEqual([
      "제2조에 따라 미달",
      "제3조에 따라 미달",
    ]);
  });

  it("lists rows in the new order with removed nodes after their old predecessor", () => {
    expect(rows.map((r) => r.id)).toEqual([
      "c1",
      "purpose",
      "name",
      "name1",
      "name2",
      "vote",
      "c2",
      "elect",
      "elect1",
      "elect2",
      "new",
      "e2i1",
      "e2i2",
      "term",
      "term1",
      "term2",
    ]);
  });
});

describe("article history", () => {
  const eds = [
    edition("e1", before()),
    edition(
      "e2",
      after(),
      { promulgatedAt: "2026-12-19", effectiveAt: "2026-12-19" },
      "am1",
    ),
  ];

  it("records each article's changes per edition", () => {
    const all = articleHistories(eds);
    expect(all.get("purpose")!.map((c) => c.change)).toEqual(["added"]);
    expect(articleHistory(eds, "term")).toEqual([
      {
        editionId: "e1",
        amendmentId: null,
        change: "initial",
        label: "제4조",
        title: "임기",
      },
      {
        editionId: "e2",
        amendmentId: "am1",
        change: "changed",
        label: "제5조",
        title: "임기",
      },
    ]);
    expect(articleHistory(eds, "elect").map((c) => c.change)).toEqual([
      "initial",
      "changed",
    ]);
    expect(articleHistory(eds, "name").map((c) => c.change)).toEqual([
      "initial",
      "renumbered",
    ]);
    expect(articleHistory(eds, "vote").map((c) => c.change)).toEqual([
      "initial",
      "changed",
    ]); // 장 이동
    expect(lastAmended(articleHistory(eds, "term"))?.editionId).toBe("e2");
    expect(lastAmended(articleHistory(eds, "name"))).toBeNull();
  });

  it("records a removed article", () => {
    const gone = before();
    gone[1].children.splice(2, 1); // 임기 삭제
    const h = articleHistory(
      [edition("e1", before()), edition("e2", gone, {}, "am")],
      "term",
    );
    expect(h.map((c) => c.change)).toEqual(["initial", "removed"]);
  });
});

describe("legacy view", () => {
  it("renders the shape the current public page reads", () => {
    const view = toLegacyView(after(), [
      { amendmentId: "am1", nodes: [art("ad1", "경과", [t("종전 규정")])] },
    ]);
    expect(view.chapters[1].articles[0]).toEqual({
      no: 4,
      title: "당선",
      clauses: [
        { label: "①", text: "과반수" },
        {
          label: "②",
          text: "다음 각 호",
          items: ["새 호", "동수"],
          ordered: true,
        },
      ],
    });
    expect(view.chapters[0].articles[2]).toEqual({
      no: 3,
      title: "투표권",
      clauses: [{ text: "정회원에게" }],
    });
    expect(view.addenda).toEqual([
      { no: 1, title: "경과", clauses: [{ text: "종전 규정" }] },
    ]);
  });
});
