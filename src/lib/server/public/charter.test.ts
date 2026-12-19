// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);

import { __putRawDoc, __reset, __sql } from "$lib/server/data/store-memory";
import { _resetDataLayerForTests, getTable } from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { indexDocument, walk } from "$lib/domain/charter";
import type {
  CharterAmendment,
  CharterDocument,
  CharterEdition,
} from "$lib/server/data/schemas";
import type { ViewNode } from "$lib/charter-view";
import {
  loadAmendment,
  loadBylawPage,
  loadCharterHistory,
  loadCharterPage,
  loadEdition,
  wordDiff,
} from "./charter";

/**
 * 회칙 공개 화면의 재료 (설계 §4). 시드 마이그레이션(두 판, 2026-12-19 개정)을
 * 메모리 저장소에 넣고 읽는다 — dev·실측 서버가 보는 것과 같은 데이터다.
 */

const SEED = "supabase/migrations/20261219000100_charter_seed.sql";
const TABLES = [
  "charter-documents",
  "charter-editions",
  "charter-amendments",
] as const;
const TODAY = "2026-12-20";

async function resetCaches() {
  for (const t of TABLES) await invalidateCache(`table_${t}`);
}

beforeEach(async () => {
  await __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  await __sql(
    `do $replay$ begin execute $file$${readFileSync(SEED, "utf8")}$file$; end $replay$`,
  );
  await resetCaches();
});

async function seedRows() {
  return {
    documents: await getTable("charter-documents"),
    editions: await getTable("charter-editions"),
    amendments: await getTable("charter-amendments"),
  };
}

async function put(rows: {
  documents?: CharterDocument[];
  editions?: CharterEdition[];
  amendments?: CharterAmendment[];
}) {
  const docs = {
    "charter-documents": rows.documents,
    "charter-editions": rows.editions,
    "charter-amendments": rows.amendments,
  };
  for (const [name, list] of Object.entries(docs))
    if (list)
      await __putRawDoc("table", name, { schemaVersion: 1, rows: list });
  await resetCaches();
}

/** 판 하나에서 "제11조" 같은 번호로 노드 id */
function idOf(e: CharterEdition, label: string, article?: string) {
  const index = indexDocument(e.body, e.addenda);
  for (const info of index.values()) {
    if (info.addendumBlock !== null) continue;
    if (article && `제${info.articleNo}조` !== article) continue;
    if (info.label === label) return info.node.id;
  }
  throw new Error(`no ${article ?? ""} ${label}`);
}

function flat(nodes: ViewNode[]): ViewNode[] {
  return nodes.flatMap((n) => [n, ...flat(n.children)]);
}

const article = (nodes: ViewNode[], label: string) =>
  flat(nodes).find((n) => n.kind === "article" && n.label === label)!;

/** 시행 예정 개정: 제11조 ① 글을 바꾸고 2027-03-01 시행 */
async function addScheduled(effectiveAt: string | null = "2027-03-01") {
  const { editions, amendments } = await seedRows();
  const e2 = editions.find((e) => e.id === "charter-e2")!;
  const body = structuredClone(e2.body);
  const termId = idOf(e2, "①", "제11조");
  for (const n of walk(body))
    if (n.id === termId) n.text = [{ t: "회장단의 임기는 2년으로 한다." }];
  const e3: CharterEdition = {
    ...e2,
    id: "charter-e3",
    amendmentId: "a3",
    promulgatedAt: "2026-12-20",
    effectiveAt,
    body,
  };
  const a3: CharterAmendment = {
    ...amendments[0],
    id: "a3",
    title: "임기 연장 개정",
    reason: "임기를 늘린다.",
    proposedBy: "executive-meeting",
    proposedAt: "2026-12-01",
    resolvedAt: "2026-12-10",
    promulgatedBy: "member-president",
    promulgatedAt: "2026-12-20",
    effectiveAt,
    editionIds: ["charter-e3"],
    drafts: [
      {
        documentId: "charter",
        baseEditionId: "charter-e2",
        newDocument: null,
        body,
        addendum: [],
      },
    ],
  };
  await put({ editions: [...editions, e3], amendments: [...amendments, a3] });
  return { termId };
}

describe("charter page (current edition from the database)", () => {
  it("renders the seeded current edition with anchors, refs, marks and addenda", async () => {
    const page = (await loadCharterPage(TODAY))!;
    const { editions } = await seedRows();
    const e2 = editions.find((e) => e.id === "charter-e2")!;
    expect(page.editionId).toBe("charter-e2");
    expect(page.scheduled).toEqual([]);
    expect(page.bylaws).toEqual([]);
    const doc = page.document!;
    expect(doc.body.map((c) => c.anchor)).toEqual(
      Array.from({ length: 9 }, (_, i) => `제${i + 1}장`),
    );
    // 회원 페이지가 거는 #제5조
    expect(article(doc.body, "제5조").anchor).toBe("제5조");

    // 조마다 마지막 개정 — 공포일이 없어 개정명으로
    const href = "/about/charter/amendments/charter-a-2026-12-19";
    expect(article(doc.body, "제11조").amended).toEqual({
      text: "2026-12-19 개정",
      href,
    });
    expect(article(doc.body, "제1조").amended).toEqual({
      text: "신설 · 2026-12-19 개정",
      href,
    });
    expect(article(doc.body, "제3조").amended).toBeNull();

    // 제18조 ③ "제11조 1항"은 제11조 ①로 가는 링크
    const p = flat(article(doc.body, "제18조").children).find(
      (n) => n.label === "③",
    )!;
    const ref = p.parts.find((x) => x.href)!;
    expect(ref).toEqual({
      text: "제11조 1항",
      href: `#n-${idOf(e2, "①", "제11조")}`,
    });

    expect(doc.addenda).toHaveLength(1);
    expect(doc.addenda[0].amendment).toEqual({ text: "2026-12-19 개정", href });
    expect(doc.addenda[0].nodes.map((n) => [n.anchor, n.title])).toEqual([
      ["부칙제1조", "임기에 관한 경과조치"],
    ]);
  });

  it("shows a promulgated edition that is not yet in effect as scheduled", async () => {
    const { termId } = await addScheduled();
    const before = (await loadCharterPage(TODAY))!;
    expect(before.editionId).toBe("charter-e2");
    expect(before.scheduled).toEqual([
      {
        editionId: "charter-e3",
        editionHref: "/about/charter/editions/charter-e3",
        effectiveAt: "2027-03-01",
        amendment: {
          text: "임기 연장 개정",
          href: "/about/charter/amendments/a3",
        },
      },
    ]);
    expect(article(before.document!.body, "제11조").amended?.text).toBe(
      "2026-12-19 개정",
    );

    const after = (await loadCharterPage("2027-03-01"))!;
    expect(after.editionId).toBe("charter-e3");
    expect(after.scheduled).toEqual([]);
    expect(article(after.document!.body, "제11조").amended).toEqual({
      text: "개정 2026-12-20",
      href: "/about/charter/amendments/a3",
    });
    expect(
      flat(after.document!.body).find((n) => n.id === termId)!.parts,
    ).toEqual([{ text: "회장단의 임기는 2년으로 한다.", href: null }]);
  });

  it("returns null without a charter document, and hides draft amendments", async () => {
    await put({ documents: [], editions: [], amendments: [] });
    expect(await loadCharterPage(TODAY)).toBeNull();
    expect(await loadCharterHistory(TODAY)).toEqual([]);
  });
});

describe("bylaws", () => {
  async function addBylaw() {
    const { documents, editions } = await seedRows();
    const e2 = editions.find((e) => e.id === "charter-e2")!;
    const basis = idOf(e2, "제5조");
    const term = idOf(e2, "①", "제11조");
    await put({
      documents: [
        ...documents,
        {
          id: "bylaw-join",
          kind: "bylaw",
          title: "입회 세칙",
          basisNodeId: basis,
          order: 1,
        },
      ],
      editions: [
        ...editions,
        {
          id: "bylaw-join-e1",
          documentId: "bylaw-join",
          amendmentId: null,
          promulgatedAt: null,
          effectiveAt: null,
          body: [
            {
              id: "bj1",
              kind: "article",
              title: "목적",
              text: [
                { t: "이 세칙은 " },
                { ref: basis },
                { t: "와 " },
                { ref: term },
                { t: "에 따라 입회를 정한다." },
              ],
              children: [],
            },
          ],
          addenda: [],
        },
      ],
    });
    return { basis, term };
  }

  it("links a bylaw to its basis article and back", async () => {
    const { basis, term } = await addBylaw();
    const bylaw = (await loadBylawPage("bylaw-join", TODAY))!;
    expect(bylaw.basis).toEqual({
      text: "회칙 제5조(정회원 및 준회원)",
      href: `/about/charter#n-${basis}`,
    });
    const [a] = bylaw.document!.body;
    expect(a.anchor).toBe("제1조");
    expect(a.parts.filter((p) => p.href)).toEqual([
      { text: "회칙 제5조", href: `/about/charter#n-${basis}` },
      { text: "회칙 제11조 1항", href: `/about/charter#n-${term}` },
    ]);

    const charter = (await loadCharterPage(TODAY))!;
    expect(charter.bylaws).toEqual([
      {
        id: "bylaw-join",
        title: "입회 세칙",
        href: "/about/bylaws/bylaw-join",
        basis: {
          text: "회칙 제5조(정회원 및 준회원)",
          href: `/about/charter#n-${basis}`,
        },
      },
    ]);
    expect(article(charter.document!.body, "제5조").bylaws).toEqual([
      { text: "입회 세칙", href: "/about/bylaws/bylaw-join" },
    ]);
  });

  it("404s for unknown ids and for the charter itself", async () => {
    await addBylaw();
    expect(await loadBylawPage("nope", TODAY)).toBeNull();
    expect(await loadBylawPage("charter", TODAY)).toBeNull();
  });
});

describe("history, editions and amendments", () => {
  it("lists amendments newest first, then the original edition, with unknown dates as null", async () => {
    await addScheduled();
    expect(await loadCharterHistory(TODAY)).toEqual([
      {
        id: "a3",
        title: "임기 연장 개정",
        kindLabel: "일부개정",
        promulgatedAt: "2026-12-20",
        effectiveAt: "2027-03-01",
        href: "/about/charter/amendments/a3",
        documents: ["회칙"],
        state: "scheduled",
      },
      {
        id: "charter-a-2026-12-19",
        title: "2026-12-19 개정",
        kindLabel: "일부개정",
        promulgatedAt: null,
        effectiveAt: null,
        href: "/about/charter/amendments/charter-a-2026-12-19",
        documents: ["회칙"],
        state: "current",
      },
      {
        id: "charter-e1",
        title: "회칙 최초 판",
        kindLabel: "최초 판",
        promulgatedAt: null,
        effectiveAt: null,
        href: "/about/charter/editions/charter-e1",
        documents: ["회칙"],
        state: "past",
      },
    ]);
  });

  it("frames each edition by its period", async () => {
    await addScheduled();
    const e1 = (await loadEdition("charter-e1", TODAY))!;
    expect(e1.edition).toMatchObject({
      state: "past",
      from: null,
      to: null,
      next: {
        text: "2026-12-19 개정",
        href: "/about/charter/amendments/charter-a-2026-12-19",
      },
      amendment: null,
    });
    // 첫 판에는 개정 표시가 없다
    expect(flat(e1.document.body).some((n) => n.amended)).toBe(false);
    expect(article(e1.document.body, "제1조").title).toBe("명칭");

    expect((await loadEdition("charter-e2", TODAY))!.edition).toMatchObject({
      state: "current",
      next: null,
      amendment: { text: "2026-12-19 개정" },
    });
    expect((await loadEdition("charter-e3", TODAY))!.edition).toMatchObject({
      state: "scheduled",
      from: "2027-03-01",
    });
    expect(await loadEdition("nope", TODAY)).toBeNull();
  });

  it("builds the promulgation and the old/new comparison table", async () => {
    const page = (await loadAmendment("charter-a-2026-12-19", TODAY))!;
    expect(page.amendment).toEqual({
      id: "charter-a-2026-12-19",
      title: "2026-12-19 개정",
      kindLabel: "일부개정",
      proposedBy: null,
      proposedAt: null,
      resolvedAt: null,
      promulgatedAt: null,
      effectiveAt: null,
      reason: null,
    });
    const [c] = page.changes;
    expect(c.baseEditionHref).toBe("/about/charter/editions/charter-e1");
    expect(
      c.rows.map((r) => `${r.status} ${r.new?.citation ?? r.old!.citation}`),
    ).toEqual([
      "added 제1조",
      "kept 제2조 ②",
      "kept 제11조 ①",
      "kept 제17조 ③ 4.",
      "kept 제18조 ①",
      "kept 제18조 ① 1.",
      "kept 제18조 ① 2.",
      "kept 제18조 ① 3.",
      "kept 제20조 ② 1.",
      "kept 제20조 ③ 1.",
      "kept 제22조",
      "kept 제24조",
    ]);
    const added = c.rows[0];
    expect(added.old).toBeNull();
    expect(added.new!.title).toEqual([{ text: "목적", changed: true }]);
    // 6개월 → 1년: 바뀐 낱말만 강조
    const term = c.rows.find((r) => r.new?.citation === "제11조 ①")!;
    expect(term.old!.citation).toBe("제10조 ①");
    expect(term.old!.text.filter((p) => p.changed).map((p) => p.text)).toEqual([
      "6개월로",
    ]);
    expect(term.new!.text.filter((p) => p.changed).map((p) => p.text)).toEqual([
      "1년으로",
    ]);
    expect(c.renumbered).toEqual(["제1조~제30조 → 제2조~제31조"]);
    expect(c.addendum.map((n) => n.title)).toEqual(["임기에 관한 경과조치"]);
    expect(JSON.stringify(page)).not.toContain("promulgatedBy");
  });

  it("404s for unknown, draft and withdrawn amendments", async () => {
    const { amendments } = await seedRows();
    await put({
      amendments: [
        ...amendments,
        {
          ...amendments[0],
          id: "draft-1",
          status: "draft",
          editionIds: [],
          promulgatedAt: null,
        },
      ],
    });
    expect(await loadAmendment("nope", TODAY)).toBeNull();
    expect(await loadAmendment("draft-1", TODAY)).toBeNull();
  });
});

describe("wordDiff", () => {
  it("marks only the changed words and glues spaces between them", () => {
    expect(wordDiff("a b c d", "a x y d")).toEqual({
      old: [
        { text: "a ", changed: false },
        { text: "b c", changed: true },
        { text: " d", changed: false },
      ],
      new: [
        { text: "a ", changed: false },
        { text: "x y", changed: true },
        { text: " d", changed: false },
      ],
    });
    expect(wordDiff("", "new")).toEqual({
      old: [],
      new: [{ text: "new", changed: true }],
    });
    expect(wordDiff("same", "same").new).toEqual([
      { text: "same", changed: false },
    ]);
  });
});
