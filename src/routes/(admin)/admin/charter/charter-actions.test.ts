// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$env/dynamic/private", () => ({ env: {} }));
vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);
const mail = vi.hoisted(() => ({
  calls: [] as { event: string; vars: Record<string, string> }[],
  ok: true,
}));
vi.mock("$lib/server/mail/dispatch", () => ({
  emitMailEvent: async (
    event: string,
    vars: Record<string, string>,
    ctx: { tally?: { sent: number; failed: number } } = {},
  ) => {
    mail.calls.push({ event, vars });
    if (ctx.tally) ctx.tally[mail.ok ? "sent" : "failed"]++;
    return mail.ok;
  },
}));

import { __auditRows, __reset, __sql } from "$lib/server/data/store-memory";
import { _resetDataLayerForTests, mutate } from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { currentTerm } from "$lib/server/core/semester";
import { nowKstIso } from "$lib/server/core/time";
import { indexDocument, walk, type CharterNode } from "$lib/domain/charter";
import { seedStudyActor } from "$lib/server/services/study-actor-fixture";
import {
  amendmentVersion,
  charterAdminView,
  createAmendmentDraft,
} from "$lib/server/services/charter";
import { actions as listActions } from "./+page.server";
import { actions as editActions } from "./amendments/[id]/+page.server";

/**
 * /admin/charter 액션 — 초안 만들기·고치기·철회, 공포(회장만), 기록 채우기.
 * 공포·채우기는 실제 흐름(PGlite, 같은 마이그레이션)과 이관 시드 위에서 돈다.
 */

const SEED = "supabase/migrations/20261219000100_charter_seed.sql";
const TABLES = [
  "charter-documents",
  "charter-editions",
  "charter-amendments",
  "members",
  "private-info",
  "registrations",
  "mail-templates",
] as const;
const today = () => nowKstIso().slice(0, 10);

const localsFor = (memberId: string, isAdmin = true) =>
  ({
    member: {
      memberId,
      privateInfoId: `actor-pi-${memberId}`,
      name: memberId,
      status: "regular",
      isAdmin,
      isAlumni: false,
      registered: true,
      capabilities: [],
    },
    auth: async () => ({
      user: { email: `actor-${memberId}@example.test`, name: memberId },
    }),
  }) as unknown as App.Locals;

function post(
  locals: App.Locals,
  fields: Record<string, string | string[]>,
  params: Record<string, string> = {},
) {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields))
    for (const x of Array.isArray(v) ? v : [v]) data.append(k, x);
  return {
    request: { formData: async () => data },
    locals,
    params,
  } as never;
}

async function giveRole(memberId: string, title: string) {
  await mutate("members", (rows) =>
    rows.map((m) =>
      m.id === memberId
        ? { ...m, roles: [...m.roles, { term: currentTerm(), title }] }
        : m,
    ),
  );
}

const pres = () => localsFor("pres");
const adm = () => localsFor("adm");

beforeEach(async () => {
  await __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  for (const t of TABLES) await invalidateCache(`table_${t}`);
  await __sql(
    `do $replay$ begin execute $file$${readFileSync(SEED, "utf8")}$file$; end $replay$`,
  );
  await seedStudyActor("pres", { admin: true });
  await seedStudyActor("adm", { admin: true });
  await seedStudyActor("plain");
  await giveRole("pres", "회장");
  await giveRole("adm", "부회장");
  mail.calls = [];
  mail.ok = true;
});

const metaFields = {
  title: "임기 개정",
  kind: "partial",
  reason: "임기를 맞춘다",
  proposedBy: "executive-meeting",
  proposedAt: "",
  resolvedAt: "",
};

const amendmentCount = async () => (await charterAdminView()).amendments.length;

/** 리다이렉트로 끝나는 액션의 도착지 */
async function redirectOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return (e as { location?: string }).location ?? String(e);
  }
  return null;
}

describe("?/create", () => {
  it("creates a draft from the latest edition and redirects to the editor", async () => {
    const to = await redirectOf(
      listActions.create(
        post(adm(), { ...metaFields, documentIds: ["charter"] }),
      ),
    );
    const { amendments } = await charterAdminView();
    const created = amendments.find((a) => a.status === "draft")!;
    expect(to).toBe(`/admin/charter/amendments/${created.id}`);
    expect(created).toMatchObject({
      title: "임기 개정",
      reason: "임기를 맞춘다",
      drafts: [{ documentId: "charter", baseEditionId: "charter-e2" }],
    });
  });

  it("creates a new bylaw draft with a basis article", async () => {
    const { editions } = await charterAdminView();
    const basis = [...indexDocument(editions[1].body).values()].find(
      (i) => i.kind === "article" && i.articleNo === 3,
    )!.node.id;
    await redirectOf(
      listActions.create(
        post(adm(), {
          ...metaFields,
          kind: "enactment",
          newBylaw: "on",
          bylawTitle: "입회 세칙",
          bylawBasisNodeId: basis,
        }),
      ),
    );
    const created = (await charterAdminView()).amendments.find(
      (a) => a.status === "draft",
    )!;
    expect(created.drafts).toMatchObject([
      {
        baseEditionId: null,
        newDocument: { kind: "bylaw", title: "입회 세칙", basisNodeId: basis },
        body: [],
      },
    ]);
  });

  it("returns field issues and writes nothing on bad input", async () => {
    const before = await amendmentCount();
    const out = (await listActions.create(
      post(adm(), {
        ...metaFields,
        title: " ",
        proposedAt: "2026-12-10",
        resolvedAt: "2026-12-01",
        newBylaw: "on",
        bylawTitle: "",
        bylawBasisNodeId: "nope",
      }),
    )) as unknown as {
      status: number;
      data: { issues: Record<string, string> };
    };
    expect(out.status).toBe(400);
    expect(out.data.issues).toMatchObject({
      title: "개정명을 적어 주세요.",
      resolvedAt: "의결일이 발의일보다 앞입니다.",
      bylawTitle: "새 세칙의 이름을 적어 주세요.",
    });
    const none = (await listActions.create(
      post(adm(), { ...metaFields }),
    )) as unknown as {
      status: number;
      data: { issues: Record<string, string> };
    };
    expect(none.data.issues.documentIds).toMatch(/하나 이상/);
    expect(await amendmentCount()).toBe(before);
    expect(
      (await __auditRows()).filter((r) => r.action.startsWith("charter.")),
    ).toEqual([]);
  });

  it("refuses non-admins", async () => {
    const out = (await listActions.create(
      post(localsFor("plain", false), {
        ...metaFields,
        documentIds: ["charter"],
      }),
    )) as unknown as { status: number };
    expect(out.status).toBe(403);
    expect(await amendmentCount()).toBe(1);
  });
});

/** 초안 하나와 편집기가 보낼 drafts 값 */
async function draft() {
  const a = await createAmendmentDraft(
    {
      title: "임기 개정",
      kind: "partial",
      reason: "임기를 맞춘다",
      proposedBy: null,
      proposedAt: null,
      resolvedAt: null,
    },
    ["charter"],
    "adm",
  );
  return a;
}

const editsOf = (body: CharterNode[], addendum: CharterNode[] = []) =>
  JSON.stringify([
    { documentId: "charter", body, addendum, newDocument: null },
  ]);

describe("?/save", () => {
  it("saves the edited tree and meta with the version the editor read", async () => {
    const a = await draft();
    const body = structuredClone(a.drafts[0].body);
    // 제1장 끝에 조 하나 신설 — 제16조(의 노드)를 참조한다
    const target = [...walk(body)].find(
      (n) =>
        n.kind === "article" && indexDocument(body).get(n.id)!.articleNo === 16,
    )!;
    body[0].children.push({
      id: "nnew0000001",
      kind: "article",
      title: "신설",
      text: [{ t: "회장은 " }, { ref: target.id }, { t: "에 따른다." }],
      children: [],
    });
    const out = (await editActions.save(
      post(
        adm(),
        {
          ...metaFields,
          title: "임기 개정(수정)",
          drafts: editsOf(body),
          version: amendmentVersion(a),
        },
        { id: a.id },
      ),
    )) as unknown as { operation: string; version: string };
    expect(out.operation).toBe("saved");
    const stored = (await charterAdminView()).amendments.find(
      (x) => x.id === a.id,
    )!;
    expect(stored.title).toBe("임기 개정(수정)");
    expect(stored.drafts[0].body).toEqual(body);
    expect(stored.drafts[0].baseEditionId).toBe("charter-e2");
    expect(out.version).toBe(amendmentVersion(stored));
  });

  it("answers a stale version with a conflict and keeps the stored draft", async () => {
    const a = await draft();
    const stale = amendmentVersion(a);
    await editActions.save(
      post(
        adm(),
        {
          ...metaFields,
          reason: "먼저",
          drafts: editsOf(a.drafts[0].body),
          version: stale,
        },
        { id: a.id },
      ),
    );
    const out = (await editActions.save(
      post(
        pres(),
        {
          ...metaFields,
          reason: "나중",
          drafts: editsOf(a.drafts[0].body),
          version: stale,
        },
        { id: a.id },
      ),
    )) as unknown as {
      status: number;
      data: { conflict: boolean; message: string; currentVersion: string };
    };
    expect(out.status).toBe(409);
    expect(out.data.conflict).toBe(true);
    expect(out.data.message).toMatch(/다른 관리자가/);
    const stored = (await charterAdminView()).amendments.find(
      (x) => x.id === a.id,
    )!;
    expect(stored.reason).toBe("먼저");
    expect(out.data.currentVersion).toBe(amendmentVersion(stored));
  });

  it("returns issues and writes nothing for bad meta, bad JSON or a broken tree", async () => {
    const a = await draft();
    const v = amendmentVersion(a);
    const broken = structuredClone(a.drafts[0].body);
    broken[0].children[0].title = "";
    for (const fields of [
      { ...metaFields, kind: "nope", drafts: editsOf(a.drafts[0].body) },
      { ...metaFields, drafts: "{not json" },
      { ...metaFields, drafts: editsOf(broken) },
      {
        ...metaFields,
        drafts: JSON.stringify([
          { documentId: "other", body: [], addendum: [], newDocument: null },
        ]),
      },
    ]) {
      const out = (await editActions.save(
        post(adm(), { ...fields, version: v }, { id: a.id }),
      )) as unknown as {
        status: number;
        data: { issues: Record<string, string> };
      };
      expect(out.status).toBe(400);
      expect(Object.keys(out.data.issues).length).toBeGreaterThan(0);
    }
    const stored = (await charterAdminView()).amendments.find(
      (x) => x.id === a.id,
    )!;
    expect(amendmentVersion(stored)).toBe(v);
  });

  it("refuses non-admins", async () => {
    const a = await draft();
    const out = (await editActions.save(
      post(
        localsFor("plain", false),
        { ...metaFields, drafts: editsOf([]), version: amendmentVersion(a) },
        { id: a.id },
      ),
    )) as unknown as { status: number };
    expect(out.status).toBe(403);
  });
});

describe("?/withdraw", () => {
  it("withdraws a draft and refuses non-admins", async () => {
    const a = await draft();
    const refused = (await listActions.withdraw(
      post(localsFor("plain", false), { id: a.id }),
    )) as unknown as { status: number };
    expect(refused.status).toBe(403);
    const out = (await listActions.withdraw(
      post(adm(), { id: a.id }),
    )) as unknown as {
      operation: string;
    };
    expect(out.operation).toBe("withdrawn");
    expect(
      (await charterAdminView()).amendments.find((x) => x.id === a.id)!.status,
    ).toBe("withdrawn");
    expect(
      await redirectOf(editActions.withdraw(post(adm(), {}, { id: a.id }))),
    ).toBeNull(); // 이미 철회 — 실패로 답한다(리다이렉트 없음)
  });
});

describe("?/promulgate", () => {
  const promulgate = async (
    locals: App.Locals,
    id: string,
    extra: Record<string, string> = {},
  ) => {
    const a = (await charterAdminView()).amendments.find((x) => x.id === id)!;
    return editActions.promulgate(
      post(
        locals,
        { confirmed: "yes", version: amendmentVersion(a), ...extra },
        { id },
      ),
    ) as Promise<Record<string, unknown>>;
  };

  it("lets the current-term 회장 promulgate without mail", async () => {
    const a = await draft();
    const out = await promulgate(pres(), a.id);
    expect(out).toMatchObject({
      operation: "promulgated",
      promulgatedAt: today(),
      effectiveAt: today(),
      mail: "off",
    });
    expect(mail.calls).toEqual([]);
    expect(
      (await charterAdminView()).amendments.find((x) => x.id === a.id)!.status,
    ).toBe("promulgated");
  });

  it("refuses another admin on the server (not only by hiding the button)", async () => {
    const a = await draft();
    const out = (await promulgate(adm(), a.id, {
      sendMail: "on",
    })) as unknown as {
      status: number;
      data: { error: string; message: string };
    };
    expect(out.status).toBe(403);
    expect(out.data.message).toMatch(/회장만/);
    expect(mail.calls).toEqual([]);
    expect(
      (await charterAdminView()).amendments.find((x) => x.id === a.id)!.status,
    ).toBe("draft");
  });

  it("sends one announcement when mail is checked", async () => {
    const a = await draft();
    const out = await promulgate(pres(), a.id, { sendMail: "on" });
    expect(out.mail).toBe("sent");
    expect(mail.calls).toHaveLength(1);
    expect(mail.calls[0].event).toBe("charter.promulgated");
    expect(mail.calls[0].vars).toMatchObject({
      title: "임기 개정",
      reason: "임기를 맞춘다",
      amendmentUrl: `https://snumps.vercel.app/about/charter/amendments/${a.id}`,
    });
  });

  it("reports a mail failure without undoing the promulgation", async () => {
    mail.ok = false;
    const a = await draft();
    const out = await promulgate(pres(), a.id, { sendMail: "on" });
    expect(out).toMatchObject({ operation: "promulgated", mail: "failed" });
    expect(mail.calls).toHaveLength(1);
    expect(
      (await charterAdminView()).amendments.find((x) => x.id === a.id)!.status,
    ).toBe("promulgated");
  });

  it("refuses an early effective date, a missing confirmation and a stale version", async () => {
    const a = await draft();
    const early = (await promulgate(pres(), a.id, {
      effectiveAt: "2000-01-01",
    })) as unknown as {
      status: number;
      data: { issues: Record<string, string> };
    };
    expect(early.data.issues.effectiveAt).toMatch(/앞설 수 없습니다/);
    const unconfirmed = (await promulgate(pres(), a.id, {
      confirmed: "",
    })) as unknown as { status: number };
    expect(unconfirmed.status).toBe(400);
    const stale = (await promulgate(pres(), a.id, {
      version: "old",
    })) as unknown as {
      status: number;
    };
    expect(stale.status).toBe(409);
    expect(
      (await charterAdminView()).amendments.find((x) => x.id === a.id)!.status,
    ).toBe("draft");
  });

  it("blocks a draft with a dangling reference", async () => {
    const a = await draft();
    const body = structuredClone(a.drafts[0].body);
    [...walk(body)].find((n) => n.kind === "paragraph")!.text = [
      { t: "없는 " },
      { ref: "ngone0000000" },
    ];
    await editActions.save(
      post(
        adm(),
        { ...metaFields, drafts: editsOf(body), version: amendmentVersion(a) },
        { id: a.id },
      ),
    );
    const out = (await promulgate(pres(), a.id)) as unknown as {
      status: number;
      data: { message: string };
    };
    expect(out.status).toBe(400);
    expect(out.data.message).toMatch(/어긋난 참조 1곳/);
  });
});

describe("?/fill", () => {
  it("fills only empty fields of the imported amendment", async () => {
    const out = (await editActions.fill(
      post(
        adm(),
        {
          title: "회장단 임기 개정",
          reason: "",
          proposedBy: "",
          proposedAt: "",
          resolvedAt: "",
          promulgatedAt: "2026-12-19",
          effectiveAt: "2026-12-19",
          "edition.charter-e1.effectiveAt": "2024-11-29",
        },
        { id: "charter-a-2026-12-19" },
      ),
    )) as unknown as { operation: string; filled: string[] };
    expect(out.operation).toBe("filled");
    expect(out.filled.sort()).toEqual(
      [
        "charter-e1.effectiveAt",
        "effectiveAt",
        "promulgatedAt",
        "title",
      ].sort(),
    );
    const again = (await editActions.fill(
      post(
        adm(),
        {
          title: "",
          reason: "",
          proposedBy: "",
          proposedAt: "",
          resolvedAt: "",
          promulgatedAt: "2026-12-20",
          effectiveAt: "",
        },
        { id: "charter-a-2026-12-19" },
      ),
    )) as unknown as { status: number; data: { message: string } };
    expect(again.status).toBe(409);
    expect(again.data.message).toMatch(/이미 값이 있는 칸/);
  });

  it("returns issues for bad dates and refuses non-admins", async () => {
    const bad = (await editActions.fill(
      post(
        adm(),
        {
          title: "",
          reason: "",
          proposedBy: "",
          proposedAt: "2026-02-30",
          resolvedAt: "",
          promulgatedAt: "",
          effectiveAt: "",
        },
        { id: "charter-a-2026-12-19" },
      ),
    )) as unknown as {
      status: number;
      data: { issues: Record<string, string> };
    };
    expect(bad.status).toBe(400);
    expect(bad.data.issues.proposedAt).toMatch(/날짜 형식/);
    const refused = (await editActions.fill(
      post(
        localsFor("plain", false),
        { reason: "x" },
        { id: "charter-a-2026-12-19" },
      ),
    )) as unknown as { status: number };
    expect(refused.status).toBe(403);
    const a = (await charterAdminView()).amendments[0];
    expect([a.reason, a.proposedAt]).toEqual([null, null]);
  });
});
