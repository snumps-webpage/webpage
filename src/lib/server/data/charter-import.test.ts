// @vitest-environment node
import { readFileSync } from "node:fs";
import { deflateRawSync, crc32 } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./store", () => import("./store-memory"));

import { __reset, __sql, readVersion } from "./store-memory";
import { _resetDataLayerForTests, getTable } from "./tables";
import { invalidateCache } from "$lib/server/cache";
import {
  CharterAmendmentSchema,
  CharterDocumentSchema,
  CharterEditionSchema,
  type CharterEdition,
} from "./schemas";
import {
  articleHistory,
  diffDocuments,
  documentRefProblems,
  indexDocument,
  isRef,
  lastAmended,
  toLegacyView,
  walk,
} from "$lib/domain/charter";
import {
  buildCharterSeed,
  docxParagraphs,
  LITERAL_REFS,
  readZipEntry,
  SEED_MIGRATION,
  seedSql,
} from "../../../../scripts/ops/lib-charter-docx.ts";

/**
 * 회칙 이관(scripts/ops/ops-charter-import.ts, 설계 §5). 개정 전 판이 개정 전
 * 게시본(c4be05a의 charter-text.ts)과 같은지는 git 이력이 필요해 스크립트
 * `--verify-git c4be05a`로 확인한다 — CI는 얕은 clone이다.
 */

const seed = buildCharterSeed(
  readFileSync("docs/charter/history/수문연_회칙_2026-12-19_개정전.docx"),
  readFileSync("docs/charter/수문연_최종_회칙.docx"),
);
const [before, after] = seed.editions as CharterEdition[];

describe("charter import from the docx originals", () => {
  it("renders the amended edition back to exactly the published charter text", () => {
    // charter-text.ts(코드 게시본)를 지우기 전에 뜬 CHARTER·CHARTER_ADDENDA
    expect(toLegacyView(after.body, after.addenda)).toEqual(
      JSON.parse(
        readFileSync("scripts/ops/charter-text-2026-12-19.json", "utf8"),
      ),
    );
  });

  it("produces rows the table schemas accept", () => {
    for (const d of seed.documents) CharterDocumentSchema.parse(d);
    for (const e of seed.editions) CharterEditionSchema.parse(e);
    for (const a of seed.amendments) CharterAmendmentSchema.parse(a);
  });

  it("is the committed seed migration", () => {
    expect(readFileSync(SEED_MIGRATION, "utf8")).toBe(seedSql(seed));
  });

  it("matches nodes across editions: only the new 제1조(목적) is new", () => {
    const added = seed.mapping.filter((m) => m.before === null);
    expect(added.map((m) => m.after)).toEqual(["제1조"]);
    const purpose = indexDocument(after.body).get(added[0].id)!;
    expect(purpose.node.title).toBe("목적");
    // every old node survives under the same id
    const kept = new Set(seed.mapping.map((m) => m.id));
    expect([...walk(before.body)].every((n) => kept.has(n.id))).toBe(true);
    expect(seed.mapping).toHaveLength([...walk(before.body)].length + 1);
    // articles: new 제N조 ↔ old 제(N-1)조; chapters keep their numbers
    const byAfter = new Map(seed.mapping.map((m) => [m.after, m.before]));
    for (let n = 2; n <= 31; n++)
      expect(byAfter.get(`제${n}조`)).toBe(`제${n - 1}조`);
    for (let c = 1; c <= 9; c++)
      expect(byAfter.get(`제${c}장`)).toBe(`제${c}장`);
    // the bullet list that became numbered items keeps its ids
    expect(byAfter.get("제18조 ① 2.")).toBe("제17조 ① -");
    expect(byAfter.get("제20조 ② 1.")).toBe("제19조 ② 1.");
  });

  it("turns cross references into refs in the same edition and keeps the old mismatches literal", () => {
    const refs = (e: CharterEdition) => {
      const index = indexDocument(e.body, e.addenda);
      return [...walk(e.body)].flatMap((n) =>
        n.text.filter(isRef).map((s) => ({
          in: index.get(n.id)!.label,
          article: index.get(n.id)!.articleNo,
          target: index.get(s.ref)!.label,
          style: s.style ?? null,
        })),
      );
    };
    expect(refs(after)).toEqual([
      { in: "③", article: 9, target: "제4장", style: null },
      { in: "4.", article: 17, target: "제16조", style: null },
      { in: "③", article: 18, target: "①", style: "article-paragraph" }, // 제11조 1항
      { in: "제22조", article: 22, target: "제28조", style: null },
      { in: "제24조", article: 24, target: "제23조", style: null },
      { in: "②", article: 31, target: "①", style: "paragraph" }, // 제1항
    ]);
    expect(refs(before)).toEqual([
      { in: "③", article: 8, target: "제4장", style: null },
      { in: "4.", article: 16, target: "제15조", style: null },
      { in: "제21조", article: 21, target: "제27조", style: null },
      { in: "②", article: 30, target: "①", style: "paragraph" },
    ]);
    // 개정 전 제17조 ③ "제11조 1항"·제23조 "제13조"는 뜻과 번호가 어긋나 평문으로 남는다
    expect(LITERAL_REFS.map((l) => `${l.in} ${l.text}`)).toEqual([
      "제17조 ③ 제11조 1항",
      "제23조 제13조",
    ]);
    const text = (e: CharterEdition, label: string) =>
      [...walk(e.body)].find(
        (n) => indexDocument(e.body).get(n.id)!.label === label,
      )!;
    expect(text(before, "제23조").text).toEqual([
      {
        t: "필요에 따라 회장은 임시 임원진 회의를 소집할 수 있으며, 이는 제13조의 개회 및 의결 요건을 동일하게 적용하고 그 의결은 임원진 회의의 의결과 같은 효력을 가진다.",
      },
    ]);
    // the same node, retargeted by the amendment to the meeting article
    expect(text(after, "제24조").id).toBe(text(before, "제23조").id);
    expect(documentRefProblems(before.body)).toEqual([]);
    expect(documentRefProblems(after.body, after.addenda)).toEqual([]);
  });

  it("diffs the two editions into the 2026-12-19 changes", () => {
    const changed = diffDocuments(before, after)
      .filter((r) => r.changed)
      .map((r) => `${r.status} ${r.new?.citation ?? r.old!.citation}`);
    expect(changed).toEqual([
      "added 제1조",
      "kept 제2조 ②", // 영어 명칭 표기 순서
      "kept 제11조 ①", // 6개월 → 1년
      "kept 제17조 ③ 4.", // 제15조 → 제16조 (번호만 따라감)
      "kept 제18조 ①", // 아래와 같은 → 다음 각 호와 같은
      "kept 제18조 ① 1.", // - → 번호
      "kept 제18조 ① 2.",
      "kept 제18조 ① 3.",
      "kept 제20조 ② 1.", // 임기 초 → 매 학기 초
      "kept 제20조 ③ 1.",
      "kept 제22조", // 제27조 → 제28조
      "kept 제24조", // 제13조 → 제23조
    ]);
    const editions = [before, after];
    const term = seed.mapping.find((m) => m.after === "제11조")!.id;
    expect(lastAmended(articleHistory(editions, term))?.editionId).toBe(
      "charter-e2",
    );
    const name = seed.mapping.find((m) => m.after === "제2조")!.id;
    expect(articleHistory(editions, name).map((h) => h.change)).toEqual([
      "initial",
      "changed",
    ]);
  });
});

describe("charter seed migration", () => {
  beforeEach(async () => {
    await __reset();
    _resetDataLayerForTests({ backoffBaseMs: 1 });
    for (const t of [
      "charter-documents",
      "charter-editions",
      "charter-amendments",
    ])
      await invalidateCache(`table_${t}`);
  });

  const runSeed = () =>
    __sql(
      `do $replay$ begin execute $file$${readFileSync(SEED_MIGRATION, "utf8")}$file$; end $replay$`,
    );

  it("inserts once into empty tables and is safe to re-run", async () => {
    await runSeed();
    const v = await readVersion("table", "charter-editions");
    await runSeed();
    expect(await readVersion("table", "charter-editions")).toBe(v);
    expect((await getTable("charter-documents")).map((d) => d.id)).toEqual([
      "charter",
    ]);
    expect((await getTable("charter-editions")).map((e) => e.id)).toEqual([
      "charter-e1",
      "charter-e2",
    ]);
    const [amendment] = await getTable("charter-amendments");
    expect(amendment).toMatchObject({
      title: "2026-12-19 개정",
      kind: "partial",
      status: "promulgated",
      reason: null,
      promulgatedAt: null,
      effectiveAt: null,
      editionIds: ["charter-e2"],
    });
    expect(amendment.drafts[0].addendum.map((n) => n.title)).toEqual([
      "임기에 관한 경과조치",
    ]);
  });

  it("leaves tables that already hold rows alone", async () => {
    await __sql(
      `insert into app_tables (name, version, doc) values ('charter-amendments', 1,
        '{"schemaVersion":1,"rows":[{"id":"x"}]}'::jsonb)`,
    );
    await runSeed();
    const rows = await __sql<{ name: string; n: number }>(
      `select name, jsonb_array_length(doc->'rows') as n from app_tables
        where name like 'charter-%' order by name`,
    );
    expect(rows).toEqual([
      { name: "charter-amendments", n: 1 },
      { name: "charter-documents", n: 0 },
      { name: "charter-editions", n: 0 },
    ]);
  });
});

// ---- 믿지 않는 입력 ----------------------------------------------------------------

/** 파일 하나짜리 deflate zip */
function zipOf(name: string, data: Buffer): Buffer {
  const comp = deflateRawSync(data);
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc32(data), 14);
  local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc32(data), 16);
  central.writeUInt32LE(comp.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = local.length + n.length + comp.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + n.length, 12);
  end.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, n, comp, central, n, end]);
}

const xml = (inner: string) =>
  `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${inner}</w:body></w:document>`;

describe("docx reader", () => {
  it("reads a zip entry and refuses missing, oversized or corrupt ones", () => {
    const data = Buffer.from("hello".repeat(100));
    const zip = zipOf("word/document.xml", data);
    expect(readZipEntry(zip, "word/document.xml").equals(data)).toBe(true);
    expect(() => readZipEntry(zip, "word/other.xml")).toThrow(/없다/);
    expect(() => readZipEntry(zip, "word/document.xml", 10)).toThrow(/상한/);
    const corrupt = Buffer.from(zip);
    corrupt[30 + 17 + 2] ^= 0xff; // 압축 데이터 한 바이트
    expect(() => readZipEntry(corrupt, "word/document.xml")).toThrow();
    expect(() => readZipEntry(Buffer.from("not a zip"), "x")).toThrow(/zip/);
  });

  it("reads paragraphs, numbering and entities, and refuses unknown elements", () => {
    const paras = docxParagraphs(
      xml(
        `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>제1장  총칙 </w:t></w:r></w:p>` +
          `<w:p/>` +
          `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>` +
          `<w:r><w:t xml:space="preserve">A &amp; B</w:t><w:tab/><w:t>C</w:t></w:r></w:p>`,
      ),
    );
    expect(paras).toEqual([
      {
        raw: "제1장  총칙 ",
        text: "제1장 총칙",
        numbered: false,
        style: "Title",
      },
      { raw: "", text: "", numbered: false, style: null },
      { raw: "A & B\tC", text: "A & B C", numbered: true, style: null },
    ]);
    expect(() =>
      docxParagraphs(
        xml(`<w:p><w:del><w:r><w:delText>x</w:delText></w:r></w:del></w:p>`),
      ),
    ).toThrow(/모르는 요소 <w:del>/);
    expect(() =>
      docxParagraphs(
        xml(`<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr></w:pPr></w:p>`),
      ),
    ).toThrow(/2단계/);
  });
});
