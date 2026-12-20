// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Component } from "svelte";
import { render } from "svelte/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const appState = vi.hoisted(() => ({ page: { data: { isAdmin: false } } }));
vi.mock("$app/state", () => appState);
vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);

import { __reset, __sql } from "$lib/server/data/store-memory";
import { _resetDataLayerForTests } from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import {
  loadAmendment,
  loadCharterHistory,
  loadCharterPage,
  loadEdition,
} from "$lib/server/public/charter";
import CharterPage from "./+page.svelte";
import HistoryPage from "./history/+page.svelte";
import AmendmentPage from "./amendments/[id]/+page.svelte";
import EditionPage from "./editions/[id]/+page.svelte";
import { GET as oldHistory } from "./history/[period]/+server";
import { load as charterLoad } from "./+page.server";
import { load as amendmentLoad } from "./amendments/[id]/+page.server";
import { load as editionLoad } from "./editions/[id]/+page.server";
import { load as bylawLoad } from "../bylaws/[id]/+page.server";

/**
 * 회칙 공개 화면 렌더 (설계 §4). 데이터는 시드 마이그레이션 — dev·실측 서버와 같다.
 *
 * 글자 대조: 코드에 있던 옛 원문(charter-text.ts, 2026-12-19 개정본)을 지우기 전에
 * 그 CHARTER·CHARTER_ADDENDA를 scripts/ops/charter-text-2026-12-19.json으로 떠 두었다.
 * DB 현행본을 그린 화면의 장·조·항·호·부칙 글자가 그것과 한 줄씩 같아야 한다.
 */

const SEED = "supabase/migrations/20261219000100_charter_seed.sql";
const LEGACY = "scripts/ops/charter-text-2026-12-19.json";
const TODAY = "2026-12-20";

interface LegacyClause {
  label?: string;
  text: string;
  items?: string[];
  ordered?: boolean;
}
interface LegacyArticle {
  no: number;
  title: string;
  clauses: LegacyClause[];
}
const legacy = JSON.parse(readFileSync(LEGACY, "utf8")) as {
  chapters: { no: number; title: string; articles: LegacyArticle[] }[];
  addenda: LegacyArticle[];
};

beforeEach(async () => {
  appState.page.data.isAdmin = false;
  await __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  await __sql(
    `do $replay$ begin execute $file$${readFileSync(SEED, "utf8")}$file$; end $replay$`,
  );
  for (const t of [
    "charter-documents",
    "charter-editions",
    "charter-amendments",
  ])
    await invalidateCache(`table_${t}`);
});

// jsdom has no bundled types; it is only a parser here (the page renders on the server)
const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (html: string) => { window: { document: Document } };
};

/** 서버 렌더 결과를 DOM으로 */
function dom(page: unknown, data: unknown): Document {
  const html = render(page as Component<{ data: unknown }>, {
    props: { data },
  }).body;
  return new JSDOM(html).window.document;
}
const squash = (s: string | null | undefined) =>
  (s ?? "").replace(/\s+/g, " ").trim();

async function charterDom() {
  const charter = (await loadCharterPage(TODAY))!;
  return dom(CharterPage, { charter });
}

/** 조 하나의 보이는 글: 제목줄(개정 표시 뺌), 항, 호 — 화면 순서대로 */
function articleLines(section: Element): string[] {
  const h3 = section.querySelector("h3")!.cloneNode(true) as Element;
  h3.querySelectorAll(".amend-mark").forEach((m) => m.remove());
  const lines = [squash(h3.textContent)];
  for (const el of section.children) {
    if (el.matches("p.clause")) lines.push(squash(el.textContent));
    if (el.matches("ol, ul"))
      for (const li of el.children) lines.push(squash(li.textContent));
  }
  return lines;
}

function legacyLines(a: LegacyArticle): string[] {
  return [
    `제${a.no}조(${a.title})`,
    ...a.clauses.flatMap((c) => [
      squash(`${c.label ?? ""}${c.text}`),
      ...(c.items ?? []).map((t, i) => squash(c.ordered ? `${i + 1}.${t}` : t)),
    ]),
  ];
}

describe("charter page from the database", () => {
  it("shows exactly the text of the retired code-backed charter", async () => {
    const doc = await charterDom();
    const chapters = [...doc.querySelectorAll("section.chapter")];
    expect(
      chapters.map((c) => squash(c.querySelector("h2")!.textContent)),
    ).toEqual(legacy.chapters.map((c) => `제${c.no}장${c.title}`));
    chapters.forEach((chapter, i) => {
      const articles = [
        ...chapter.querySelectorAll(":scope > section.article"),
      ];
      expect(articles.map(articleLines)).toEqual(
        legacy.chapters[i].articles.map(legacyLines),
      );
    });
    const addenda = [...doc.querySelectorAll("#부칙 section.article")];
    expect(addenda.map(articleLines)).toEqual(legacy.addenda.map(legacyLines));
  });

  it("keeps the 제N조 anchors and resolves every reference to an anchor on the page", async () => {
    const doc = await charterDom();
    for (let n = 1; n <= 31; n++)
      expect(doc.getElementById(`제${n}조`)?.tagName).toBe("H3");
    expect(doc.getElementById("제5조")!.textContent).toContain("제5조");
    expect(doc.getElementById("부칙제1조")).not.toBeNull();
    const ids = [...doc.querySelectorAll("[id]")].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const refs = [...doc.querySelectorAll<HTMLAnchorElement>("a.ref")];
    expect(refs.map((a) => a.textContent)).toEqual([
      "제4장",
      "제16조",
      "제11조 1항",
      "제28조",
      "제23조",
      "제1항",
    ]);
    for (const a of refs) {
      const href = a.getAttribute("href")!;
      expect(href).toMatch(/^#n-/);
      expect(doc.getElementById(href.slice(1))).not.toBeNull();
    }
    // the TOC jumps to chapter anchors
    const toc = [...doc.querySelectorAll(".charter-toc a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(toc).toContain("#제1장");
    expect(toc).toContain("#부칙");
  });

  it("marks amended articles and groups the addenda by amendment", async () => {
    const doc = await charterDom();
    // the mark sits in the article's margin note (방주), not in the heading
    const article = (anchor: string) =>
      doc.getElementById(anchor)!.closest("section.article")!;
    const mark = article("제11조").querySelector(".article-note a.amend-mark")!;
    expect(mark.textContent).toBe("〈2026-12-19 개정〉");
    expect(mark.getAttribute("href")).toBe(
      "/about/charter/amendments/charter-a-2026-12-19",
    );
    expect(article("제3조").querySelector(".amend-mark")).toBeNull();
    const block = doc.querySelector("#부칙 .addendum-block h2")!;
    expect(squash(block.textContent)).toBe("부칙 〈2026-12-19 개정〉");
    expect(doc.body.textContent).not.toMatch(/null|undefined|Invalid Date/);
  });

  it("shows the empty bylaw section to admins only", async () => {
    expect((await charterDom()).querySelector(".bylaws")).toBeNull();
    appState.page.data.isAdmin = true;
    const admin = await charterDom();
    expect(admin.querySelector(".bylaws")!.textContent).toContain(
      "공포된 세칙이 없습니다",
    );
  });
});

describe("history, amendment and edition pages", () => {
  it("lists amendments and renders unknown dates as 일자 미기록", async () => {
    const entries = await loadCharterHistory(TODAY);
    const doc = dom(HistoryPage, { entries });
    const rows = [...doc.querySelectorAll("tbody tr")].map((tr) =>
      [...tr.querySelectorAll("td")].map((td) => squash(td.textContent)),
    );
    expect(rows).toEqual([
      ["2026-12-19 개정 현행", "일부개정", "일자 미기록", "일자 미기록"],
      ["회칙 최초 판", "최초 판", "일자 미기록", "일자 미기록"],
    ]);
    expect(doc.body.textContent).not.toMatch(/null|Invalid Date/);
  });

  it("renders the comparison table with marked words, a renumber note and the addendum", async () => {
    const data = (await loadAmendment("charter-a-2026-12-19", TODAY))!;
    const doc = dom(AmendmentPage, data);
    expect(squash(doc.querySelector(".promulgation dl")!.textContent)).toBe(
      "개정명 2026-12-19 개정 종류 일부개정 발의 기구 기록 없음 발의일 일자 미기록 의결일 일자 미기록 공포일 일자 미기록 시행일 일자 미기록",
    );
    const rows = [...doc.querySelectorAll(".diff-table tbody tr")];
    expect(rows).toHaveLength(12);
    expect(rows[0].classList.contains("added")).toBe(true);
    expect(squash(rows[0].querySelector("td.old")!.textContent)).toBe(
      "〈신설〉",
    );
    const term = rows.find((r) =>
      r.querySelector("td.new")!.textContent!.includes("제11조 ①"),
    )!;
    expect([...term.querySelectorAll("del")].map((d) => d.textContent)).toEqual(
      ["6개월로"],
    );
    expect([...term.querySelectorAll("ins")].map((d) => d.textContent)).toEqual(
      ["1년으로"],
    );
    expect(squash(doc.querySelector(".renumbered")!.textContent)).toBe(
      "번호만 바뀜 제1조~제30조 → 제2조~제31조",
    );
    expect(squash(doc.querySelector(".addendum h3")!.textContent)).toBe(
      "제1조(임기에 관한 경과조치)",
    );
    expect(doc.body.textContent).not.toMatch(/null|undefined|Invalid Date/);
  });

  it("frames a past edition by the next one", async () => {
    const data = (await loadEdition("charter-e1", TODAY))!;
    const doc = dom(EditionPage, data);
    expect(squash(doc.querySelector(".edition-banner")!.textContent)).toContain(
      "이 판은 시행일 일자 미기록부터 다음 판 시행 전까지(일자 미기록) 시행됐습니다. 다음 판: 2026-12-19 개정.",
    );
    expect(doc.getElementById("제30조")).not.toBeNull();
    expect(doc.getElementById("제31조")).toBeNull();
    expect(doc.body.textContent).not.toMatch(/null|undefined|Invalid Date/);
  });

  it("sends the old per-period history URLs to the amendment list", async () => {
    let thrown: unknown;
    try {
      await oldHistory({ params: { period: "2024-11-29" } } as never);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toMatchObject({
      status: 308,
      location: "/about/charter/history",
    });
  });

  it("loads known pages and answers 404 for unknown ids", async () => {
    const charter = (await charterLoad({} as never)) as {
      charter: { editionId: string };
    };
    expect(charter.charter.editionId).toBe("charter-e2");
    const status = async (p: Promise<unknown>) =>
      p.then(
        () => 200,
        (e: { status?: number }) => e.status,
      );
    const params = (id: string) => ({ params: { id } }) as never;
    expect(
      await status(
        amendmentLoad(params("charter-a-2026-12-19")) as Promise<unknown>,
      ),
    ).toBe(200);
    expect(
      await status(editionLoad(params("charter-e1")) as Promise<unknown>),
    ).toBe(200);
    for (const load of [amendmentLoad, editionLoad, bylawLoad])
      expect(await status(load(params("nope")) as Promise<unknown>)).toBe(404);
  });
});
