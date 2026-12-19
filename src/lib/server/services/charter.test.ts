// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$env/dynamic/private", () => ({ env: {} }));
vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);

import { __auditRows, __reset, __sql } from "$lib/server/data/store-memory";
import { expectTablesValid } from "$lib/server/data/expect-tables-valid";
import {
  _resetDataLayerForTests,
  getTableFresh,
  mutate,
} from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { AppError } from "$lib/server/core/errors";
import { currentTerm } from "$lib/server/core/semester";
import { nowKstIso } from "$lib/server/core/time";
import type { AuthenticatedActor } from "$lib/server/core/actor";
import {
  documentRefProblems,
  indexDocument,
  latestEdition,
  walk,
  type CharterNode,
} from "$lib/domain/charter";
import { draftContexts } from "$lib/domain/charter-editor";
import { seedStudyActor } from "./study-actor-fixture";
import {
  charterAdminView,
  createAmendmentDraft,
  draftRefProblems,
  amendmentVersion,
  fillCharterRecord,
  fillableRecord,
  promulgationAuthority,
  promulgateAmendment,
  publicCharter,
  updateAmendmentDraft,
  withdrawAmendment,
} from "./charter";

/**
 * 회칙 개정안 초안과 공포(flow_promulgate_charter_amendment) — 같은
 * 마이그레이션을 쓰는 PGlite에서, 이관 시드(개정 전·후 두 판) 위에서 돈다.
 */

const SEED = "supabase/migrations/20261219000100_charter_seed.sql";
const TABLES = [
  "charter-documents",
  "charter-editions",
  "charter-amendments",
  "members",
  "private-info",
  "registrations",
] as const;
const today = () => nowKstIso().slice(0, 10);

let president: AuthenticatedActor;
let admin: AuthenticatedActor;

async function giveRole(memberId: string, term: string, title: string) {
  await mutate("members", (rows) =>
    rows.map((m) =>
      m.id === memberId ? { ...m, roles: [...m.roles, { term, title }] } : m,
    ),
  );
}

beforeEach(async () => {
  await __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  for (const t of TABLES) await invalidateCache(`table_${t}`);
  await __sql(
    `do $replay$ begin execute $file$${readFileSync(SEED, "utf8")}$file$; end $replay$`,
  );
  president = await seedStudyActor("pres", { admin: true });
  admin = await seedStudyActor("adm", { admin: true });
  await giveRole("pres", currentTerm(), "회장");
  await giveRole("adm", currentTerm(), "부회장");
});

const meta = {
  title: "임기 개정",
  kind: "partial" as const,
  reason: "임기를 맞춘다",
  proposedBy: "executive-meeting" as const,
  proposedAt: null,
  resolvedAt: null,
};

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return e instanceof AppError
      ? `${e.code}${e.userMessage ? `: ${e.userMessage}` : ""}`
      : String(e);
  }
};

/** 초안의 n번째 조(번호 기준) 노드 */
const articleOf = (body: CharterNode[], no: number) =>
  [...walk(body)].find(
    (n) =>
      n.kind === "article" && indexDocument(body).get(n.id)!.articleNo === no,
  )!;

/** 제11조 ① 글을 바꾸고 부칙 한 조를 붙인 초안 */
async function editedDraft(actorId = "adm") {
  const a = await createAmendmentDraft(meta, ["charter"], actorId);
  const draft = structuredClone(a.drafts[0]);
  articleOf(draft.body, 11).children[0].text = [
    { t: "회장단의 임기는 2년으로 한다." },
  ];
  draft.addendum = [
    {
      id: "add-2027",
      kind: "article",
      title: "시행일",
      text: [{ t: "이 회칙은 공포한 날부터 시행한다." }],
      children: [],
    },
  ];
  return updateAmendmentDraft(a.id, { drafts: [draft] }, actorId);
}

describe("amendment drafts", () => {
  it("creates a draft from the latest edition and audits each change", async () => {
    const a = await createAmendmentDraft(meta, ["charter"], "adm");
    expect(a).toMatchObject({
      status: "draft",
      title: "임기 개정",
      editionIds: [],
      drafts: [
        {
          documentId: "charter",
          baseEditionId: "charter-e2",
          newDocument: null,
          addendum: [],
        },
      ],
    });
    const { editions } = await charterAdminView();
    expect(a.drafts[0].body).toEqual(editions[1].body);
    await updateAmendmentDraft(
      a.id,
      { title: "  임기 1년 개정 ", reason: "" },
      "adm",
    );
    const [stored] = (await getTableFresh("charter-amendments")).filter(
      (r) => r.id === a.id,
    );
    expect(stored).toMatchObject({ title: "임기 1년 개정", reason: null });
    expect((await __auditRows()).map((r) => r.action)).toEqual([
      "charter.amendment-create",
      "charter.amendment-update",
    ]);
  });

  it("refuses malformed trees, unknown documents and bad input", async () => {
    const a = await createAmendmentDraft(meta, ["charter"], "adm");
    const broken = structuredClone(a.drafts[0]);
    broken.body[0].children.push(structuredClone(broken.body[0].children[0])); // 같은 id
    expect(
      await codeOf(updateAmendmentDraft(a.id, { drafts: [broken] }, "adm")),
    ).toBe("VALIDATION_FAILED");
    expect(
      await codeOf(
        updateAmendmentDraft(
          a.id,
          {
            drafts: [
              { ...a.drafts[0], documentId: "nope", baseEditionId: "x" },
            ],
          },
          "adm",
        ),
      ),
    ).toBe("VALIDATION_FAILED: 없는 문서의 초안입니다.");
    expect(
      await codeOf(
        createAmendmentDraft({ ...meta, title: " " }, ["charter"], "adm"),
      ),
    ).toBe("VALIDATION_FAILED");
    expect(await codeOf(createAmendmentDraft(meta, ["nope"], "adm"))).toBe(
      "NOT_FOUND",
    );
  });

  it("withdraws a draft, which can no longer be edited", async () => {
    const a = await createAmendmentDraft(meta, ["charter"], "adm");
    await withdrawAmendment(a.id, "adm");
    const [stored] = (await getTableFresh("charter-amendments")).filter(
      (r) => r.id === a.id,
    );
    expect(stored.status).toBe("withdrawn");
    expect(stored.withdrawnAt).not.toBeNull();
    expect(
      await codeOf(updateAmendmentDraft(a.id, { title: "x" }, "adm")),
    ).toBe("CONFLICT: 이미 공포됐거나 철회된 개정안은 고칠 수 없습니다.");
    expect(await codeOf(withdrawAmendment(a.id, "adm"))).toMatch(/^CONFLICT/);
  });
});

describe("promulgation", () => {
  it("creates the edition, records the amendment and audits it in one transaction", async () => {
    const a = await editedDraft();
    const out = await promulgateAmendment(a.id, {}, president);
    expect(out).toEqual({
      editionIds: [expect.any(String)],
      promulgatedAt: today(),
      effectiveAt: today(), // 제29조 ②: 따로 정하지 않으면 공포일
    });
    const { documents, editions, amendments } = await charterAdminView();
    expect(documents.map((d) => d.id)).toEqual(["charter"]);
    expect(editions.map((e) => e.id)).toEqual([
      "charter-e1",
      "charter-e2",
      out.editionIds[0],
    ]);
    const edition = editions[2];
    expect(edition).toMatchObject({
      documentId: "charter",
      amendmentId: a.id,
      promulgatedAt: today(),
      effectiveAt: today(),
    });
    expect(edition.body).toEqual(a.drafts[0].body);
    expect(
      edition.addenda.map((b) => [b.amendmentId, b.nodes.map((n) => n.title)]),
    ).toEqual([
      ["charter-a-2026-12-19", ["임기에 관한 경과조치"]],
      [a.id, ["시행일"]],
    ]);
    expect(amendments.find((x) => x.id === a.id)).toMatchObject({
      status: "promulgated",
      promulgatedBy: "pres",
      promulgatedAt: today(),
      effectiveAt: today(),
      editionIds: out.editionIds,
    });
    const audit = (await __auditRows()).find(
      (r) => r.action === "charter.promulgate",
    );
    expect(audit).toMatchObject({
      actor: "pres",
      target_tb: "charter-amendments",
      target_id: a.id,
    });
    await expectTablesValid();
    const pub = await publicCharter();
    expect(pub.documents[0].current?.id).toBe(out.editionIds[0]);
    expect(pub.amendments.map((x) => x.id)).toEqual([
      "charter-a-2026-12-19",
      a.id,
    ]);
    expect("drafts" in pub.amendments[1]).toBe(false);
  });

  it("refuses an admin who is not the president of the promulgation term", async () => {
    const a = await editedDraft();
    const msg = "FORBIDDEN: 공포는 공포일이 속한 학기의 회장만 할 수 있습니다.";
    expect(await codeOf(promulgateAmendment(a.id, {}, admin))).toBe(msg);
    // 지난 학기의 회장도 아니다
    await giveRole("adm", "20-1", "회장");
    expect(await codeOf(promulgateAmendment(a.id, {}, admin))).toBe(msg);
    // 회장이지만 관리자가 아니면 기존 actor 계약이 거부한다
    await giveRole("adm", currentTerm(), "회장");
    await mutate("members", (rows) =>
      rows.map((m) => (m.id === "adm" ? { ...m, isAdmin: false } : m)),
    );
    expect(await codeOf(promulgateAmendment(a.id, {}, admin))).toBe(
      "FORBIDDEN",
    );
    const { amendments, editions } = await charterAdminView();
    expect(amendments.find((x) => x.id === a.id)!.status).toBe("draft");
    expect(editions).toHaveLength(2);
  });

  it("refuses withdrawn and already promulgated amendments", async () => {
    const w = await editedDraft();
    await withdrawAmendment(w.id, "adm");
    const notDraft = "CONFLICT: 이미 공포됐거나 철회된 개정안입니다.";
    expect(await codeOf(promulgateAmendment(w.id, {}, president))).toBe(
      notDraft,
    );
    expect(
      await codeOf(promulgateAmendment("charter-a-2026-12-19", {}, president)),
    ).toBe(notDraft);
    const p = await editedDraft();
    await promulgateAmendment(p.id, {}, president);
    expect(await codeOf(promulgateAmendment(p.id, {}, president))).toBe(
      notDraft,
    );
    expect(await codeOf(promulgateAmendment("missing", {}, president))).toBe(
      "NOT_FOUND",
    );
  });

  it("refuses dangling references, including to a deleted article", async () => {
    const a = await createAmendmentDraft(meta, ["charter"], "adm");
    const draft = structuredClone(a.drafts[0]);
    // 제16조(투표권)을 지운다 — 제17조 ③ 4호가 그 조를 가리킨다
    const voting = articleOf(draft.body, 16);
    for (const ch of draft.body)
      ch.children = ch.children.filter((n) => n.id !== voting.id);
    await updateAmendmentDraft(a.id, { drafts: [draft] }, "adm");
    const stored = (await getTableFresh("charter-amendments")).find(
      (r) => r.id === a.id,
    )!;
    const { documents, editions } = await charterAdminView();
    expect(draftRefProblems(stored, documents, editions)).toEqual([
      {
        documentId: "charter",
        problems: [
          {
            nodeId: expect.any(String),
            targetId: voting.id,
            problem: "missing",
          },
        ],
      },
    ]);
    expect(await codeOf(promulgateAmendment(a.id, {}, president))).toBe(
      "VALIDATION_FAILED: 없는 조문을 가리키는 참조나 근거 조문이 있습니다. 고친 뒤 공포하세요.",
    );
    expect((await charterAdminView()).editions).toHaveLength(2);
  });

  it("refuses a draft whose base edition is no longer the latest", async () => {
    const first = await editedDraft();
    const second = await createAmendmentDraft(
      { ...meta, title: "다른 개정" },
      ["charter"],
      "adm",
    );
    await promulgateAmendment(first.id, {}, president);
    expect(await codeOf(promulgateAmendment(second.id, {}, president))).toMatch(
      /^CONFLICT: 초안을 만든 뒤 다른 개정이 공포됐습니다/,
    );
  });

  it("schedules an edition with a later effective date and refuses an earlier one", async () => {
    const a = await editedDraft();
    expect(
      await codeOf(
        promulgateAmendment(a.id, { effectiveAt: "2020-01-01" }, president),
      ),
    ).toMatch(/^VALIDATION_FAILED: 시행일은/);
    expect(
      await codeOf(
        promulgateAmendment(a.id, { effectiveAt: "2099-1-1" }, president),
      ),
    ).toBe("VALIDATION_FAILED");
    const out = await promulgateAmendment(
      a.id,
      { effectiveAt: "2099-03-01" },
      president,
    );
    expect(out).toMatchObject({
      promulgatedAt: today(),
      effectiveAt: "2099-03-01",
    });
    const pub = await publicCharter();
    expect(pub.documents[0].current?.id).toBe("charter-e2");
    expect(pub.documents[0].scheduled.map((e) => e.id)).toEqual(out.editionIds);
    // 시행 예정 판을 바탕으로 한 다음 개정은 그보다 앞서 시행될 수 없다
    const next = await createAmendmentDraft(meta, ["charter"], "adm");
    expect(next.drafts[0].baseEditionId).toBe(out.editionIds[0]);
    expect(await codeOf(promulgateAmendment(next.id, {}, president))).toMatch(
      /^VALIDATION_FAILED: 시행일은/,
    );
  });

  it("creates a new bylaw document whose basis article must exist", async () => {
    const a = await createAmendmentDraft(
      { ...meta, title: "입회 세칙 제정", kind: "enactment" },
      [],
      "adm",
    );
    const charterBody = (await charterAdminView()).editions[1].body;
    const admission = articleOf(charterBody, 4); // 제4조(입회)
    const bylaw = {
      documentId: "bylaw-admission",
      baseEditionId: null,
      newDocument: {
        kind: "bylaw" as const,
        title: "입회 세칙",
        basisNodeId: "nope",
        order: 1,
      },
      body: [
        {
          id: "bl-1",
          kind: "article" as const,
          title: "목적",
          text: [
            { t: "이 세칙은 회칙 " },
            { ref: admission.id },
            { t: "에 따른 입회 절차를 정한다." },
          ],
          children: [],
        },
      ],
      addendum: [],
    };
    await updateAmendmentDraft(a.id, { drafts: [bylaw] }, "adm");
    expect(await codeOf(promulgateAmendment(a.id, {}, president))).toMatch(
      /^VALIDATION_FAILED: 없는 조문/,
    );
    await updateAmendmentDraft(
      a.id,
      {
        drafts: [
          {
            ...bylaw,
            newDocument: { ...bylaw.newDocument, basisNodeId: admission.id },
          },
        ],
      },
      "adm",
    );
    const stored = (await getTableFresh("charter-amendments")).find(
      (r) => r.id === a.id,
    )!;
    const view = await charterAdminView();
    expect(
      draftRefProblems(stored, view.documents, view.editions)[0].problems,
    ).toEqual([]);
    await promulgateAmendment(a.id, {}, president);
    const pub = await publicCharter();
    expect(
      pub.documents.map((d) => [d.document.id, d.document.basisNodeId]),
    ).toEqual([
      ["charter", null],
      ["bylaw-admission", admission.id],
    ]);
    expect(pub.documents[1].current?.addenda).toEqual([]);
    await expectTablesValid();
  });
});

describe("edition immutability", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : [p];
    });

  it("no application code writes editions or documents — only the flow and the seed", () => {
    const code = [...files("src"), ...files("scripts")].filter(
      (f) => /\.(ts|js|mjs|svelte)$/.test(f) && !f.endsWith(".test.ts"),
    );
    const writers = code.filter((f) =>
      /mutate\(\s*["'](charter-editions|charter-documents)["']/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(writers).toEqual([]);
    const sql = files("supabase/migrations").filter((f) =>
      /app_put\(\s*'charter-(editions|documents)'/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(sql.sort()).toEqual([
      "supabase/migrations/20261219000000_charter_documents.sql",
      "supabase/migrations/20261219000100_charter_seed.sql",
      // 비어 있는 날짜 칸만 채운다 — 본문·부칙은 건드리지 않는다(아래 fill 테스트)
      "supabase/migrations/20261219000200_charter_record_fill.sql",
    ]);
  });

  it("is granted to service_role only", async () => {
    await __sql(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
    end $$`);
    const migration = readFileSync(
      "supabase/migrations/20261219000000_charter_documents.sql",
      "utf8",
    );
    await __sql(
      `do $replay$ begin execute $file$${migration}$file$; end $replay$`,
    );
    const [row] = await __sql<Record<string, boolean>>(`select
      has_function_privilege('anon', 'flow_promulgate_charter_amendment(jsonb)', 'execute') as anon,
      has_function_privilege('authenticated', 'flow_promulgate_charter_amendment(jsonb)', 'execute') as authenticated,
      has_function_privilege('service_role', 'flow_promulgate_charter_amendment(jsonb)', 'execute') as service`);
    expect(row).toEqual({ anon: false, authenticated: false, service: true });
    const fill = readFileSync(
      "supabase/migrations/20261219000200_charter_record_fill.sql",
      "utf8",
    );
    await __sql(`do $replay$ begin execute $file$${fill}$file$; end $replay$`);
    const [fillRow] = await __sql<Record<string, boolean>>(`select
      has_function_privilege('anon', 'flow_fill_charter_record(jsonb)', 'execute') as anon,
      has_function_privilege('authenticated', 'flow_fill_charter_record(jsonb)', 'execute') as authenticated,
      has_function_privilege('service_role', 'flow_fill_charter_record(jsonb)', 'execute') as service`);
    expect(fillRow).toEqual({
      anon: false,
      authenticated: false,
      service: true,
    });
  });
});

describe("record fill (flow_fill_charter_record)", () => {
  const SEEDED = "charter-a-2026-12-19";
  const seeded = async () =>
    (await charterAdminView()).amendments.find((a) => a.id === SEEDED)!;

  it("fills only the null record fields of the imported amendment and its editions", async () => {
    const before = await charterAdminView();
    expect(fillableRecord(await seeded(), before.editions)).toEqual({
      fields: [
        "title",
        "reason",
        "proposedBy",
        "proposedAt",
        "resolvedAt",
        "promulgatedAt",
        "effectiveAt",
      ],
      editions: [
        { id: "charter-e1", fields: ["promulgatedAt", "effectiveAt"] },
      ],
    });
    const out = await fillCharterRecord(
      SEEDED,
      {
        fields: {
          title: "회장단 임기 개정",
          reason: "임기를 학기에 맞춘다",
          resolvedAt: "2026-12-12",
          promulgatedAt: "2026-12-19",
          effectiveAt: "2026-12-19",
        },
        editions: { "charter-e1": { effectiveAt: "2024-11-29" } },
      },
      admin,
    );
    expect(out.filled).toEqual([
      "title",
      "reason",
      "resolvedAt",
      "effectiveAt",
      "promulgatedAt",
      "charter-e1.effectiveAt",
    ]);
    const after = await charterAdminView();
    const a = after.amendments.find((x) => x.id === SEEDED)!;
    expect(a).toMatchObject({
      title: "회장단 임기 개정",
      reason: "임기를 학기에 맞춘다",
      proposedBy: null,
      proposedAt: null,
      resolvedAt: "2026-12-12",
      promulgatedAt: "2026-12-19",
      effectiveAt: "2026-12-19",
    });
    const [e1, e2] = after.editions;
    expect([e1.promulgatedAt, e1.effectiveAt]).toEqual([null, "2024-11-29"]);
    expect([e2.promulgatedAt, e2.effectiveAt]).toEqual([
      "2026-12-19",
      "2026-12-19",
    ]);
    // 본문·부칙·초안은 그대로
    expect(after.editions.map((e) => [e.body, e.addenda])).toEqual(
      before.editions.map((e) => [e.body, e.addenda]),
    );
    expect(a.drafts).toEqual(
      before.amendments.find((x) => x.id === SEEDED)!.drafts,
    );
    expect(
      (await __auditRows()).find((r) => r.action === "charter.record-fill"),
    ).toMatchObject({ actor: "adm", target_id: SEEDED });
    await expectTablesValid();
    expect(fillableRecord(a, after.editions)).toEqual({
      fields: ["proposedBy", "proposedAt"],
      editions: [{ id: "charter-e1", fields: ["promulgatedAt"] }],
    });
  });

  it("never overwrites a value and refuses the title once it is no placeholder", async () => {
    await fillCharterRecord(
      SEEDED,
      { fields: { title: "회장단 임기 개정", reason: "처음" }, editions: {} },
      admin,
    );
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          { fields: { reason: "덮어쓰기" }, editions: {} },
          admin,
        ),
      ),
    ).toMatch(/^CONFLICT: 이미 값이 있는 칸/);
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          { fields: { title: "다른 이름" }, editions: {} },
          admin,
        ),
      ),
    ).toMatch(/^CONFLICT/);
    expect((await seeded()).reason).toBe("처음");
  });

  it("keeps the dates of the editions in their stored order", async () => {
    // 이전 판만 날짜를 알면 날짜 순서에서 다음 판(모름)보다 뒤가 된다
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          {
            fields: {},
            editions: { "charter-e1": { effectiveAt: "2024-11-29" } },
          },
          admin,
        ),
      ),
    ).toMatch(/^VALIDATION_FAILED: 날짜 순서/);
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          {
            fields: { promulgatedAt: "2026-12-19", effectiveAt: "2026-12-18" },
            editions: {},
          },
          admin,
        ),
      ),
    ).toMatch(/^VALIDATION_FAILED: 날짜 순서/);
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          {
            fields: { effectiveAt: "2024-01-01" },
            editions: { "charter-e1": { effectiveAt: "2024-11-29" } },
          },
          admin,
        ),
      ),
    ).toMatch(/^VALIDATION_FAILED: 날짜 순서/);
    const { editions } = await charterAdminView();
    expect(editions.map((e) => e.effectiveAt)).toEqual([null, null]);
  });

  it("refuses drafts, unrelated editions, non-admins and empty input", async () => {
    const draft = await createAmendmentDraft(meta, ["charter"], "adm");
    expect(
      await codeOf(
        fillCharterRecord(
          draft.id,
          { fields: { proposedAt: "2026-12-01" }, editions: {} },
          admin,
        ),
      ),
    ).toMatch(/^CONFLICT: 공포된 개정안만/);
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          {
            fields: {},
            editions: { "charter-e2": { effectiveAt: "2026-12-19" } },
          },
          admin,
        ),
      ),
    ).toMatch(/^VALIDATION_FAILED: 이 개정안과 관계없는 판/);
    expect(
      await codeOf(
        fillCharterRecord(SEEDED, { fields: {}, editions: {} }, admin),
      ),
    ).toMatch(/^VALIDATION_FAILED: 채울 값을/);
    const member = await seedStudyActor("plain");
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          { fields: { reason: "x" }, editions: {} },
          member,
        ),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(
        fillCharterRecord(
          SEEDED,
          { fields: { proposedAt: "2026-02-30" }, editions: {} },
          admin,
        ),
      ),
    ).toMatch(/^VALIDATION_FAILED/);
    expect((await seeded()).reason).toBeNull();
  });
});

describe("draft edit conflicts and promulgation authority", () => {
  it("refuses a save made on a stale read and keeps the stored draft", async () => {
    const a = await createAmendmentDraft(meta, ["charter"], "adm");
    const first = await updateAmendmentDraft(
      a.id,
      { reason: "첫 저장" },
      "adm",
      { expectedVersion: amendmentVersion(a) },
    );
    expect(
      await codeOf(
        updateAmendmentDraft(a.id, { reason: "늦은 저장" }, "pres", {
          expectedVersion: amendmentVersion(a),
        }),
      ),
    ).toMatch(/^CONFLICT: 다른 관리자가/);
    const stored = (await charterAdminView()).amendments.find(
      (x) => x.id === a.id,
    )!;
    expect(stored.reason).toBe("첫 저장");
    expect(amendmentVersion(stored)).toBe(amendmentVersion(first));
  });

  it("computes the same ref problems in the browser editor as on the server", async () => {
    const a = await createAmendmentDraft(meta, ["charter"], "adm");
    const draft = structuredClone(a.drafts[0]);
    [...walk(draft.body)].find((n) => n.kind === "paragraph")!.text = [
      { t: "없는 " },
      { ref: "ngone0000000" },
    ];
    const { documents, editions } = await charterAdminView();
    const latest = documents.map((d) => {
      const e = latestEdition(editions.filter((x) => x.documentId === d.id))!;
      return {
        documentId: d.id,
        title: d.title,
        body: e.body,
        addenda: e.addenda,
      };
    });
    const browser = draftContexts(
      [
        {
          documentId: draft.documentId,
          newTitle: null,
          body: draft.body,
          addendum: draft.addendum,
        },
      ],
      latest,
    ).map((c) => ({
      documentId: c.documentId,
      problems: documentRefProblems(c.body, c.addenda, c.external),
    }));
    const server = draftRefProblems({ drafts: [draft] }, documents, editions);
    expect(browser).toEqual(server);
    expect(server[0].problems).toHaveLength(1);
  });

  it("tells a current-term 회장 admin apart from other admins", async () => {
    expect(await promulgationAuthority("pres")).toEqual({
      allowed: true,
      reason: null,
    });
    expect(await promulgationAuthority("adm")).toEqual({
      allowed: false,
      reason: "not-president",
    });
  });
});
