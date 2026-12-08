import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$env/dynamic/private", () => ({ env: {} }));
vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);

const fixedAudit = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("$lib/server/data/audit", async (importOriginal) => {
  const real = await importOriginal<typeof import("$lib/server/data/audit")>();
  return {
    ...real,
    auditStamp: () => {
      const stamp = real.auditStamp();
      return fixedAudit.id ? { ...stamp, auditId: fixedAudit.id } : stamp;
    },
  };
});

import { env } from "$env/dynamic/private";
import { __putRawDoc, __reset } from "$lib/server/data/store-memory";
import {
  _resetDataLayerForTests,
  getTableFresh,
  mutate,
} from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { resolveMember } from "$lib/server/guards/resolve-member";
import { decide } from "$lib/server/guards/zone";
import { setAdmin, updatePrivateInfo } from "./members-admin";
import { approveApplication, submitApplication } from "./membership";
import { cancelWithdrawal, requestWithdrawal } from "./withdrawal";

// A captured actor identifies the authenticated login; it carries no cached admin grant.
const actorFor = (actorId: string) => {
  const name = Object.entries(ids).find(([, id]) => id === actorId)![0];
  return {
    kind: "member" as const,
    memberId: actorId,
    emailHash: createHash("sha256").update(email(name)).digest("hex"),
  };
};
const changeAdmin = (targetId: string, value: boolean, actorId: string) =>
  setAdmin(targetId, value, actorFor(actorId));
const confirmation = (name: string) => ({
  ackInfo: true,
  ackDataPolicy: true,
  confirmName: name,
});
const email = (name: string) => `${name}@example.invalid`;
let ids: Record<string, string>;

async function apply(name: string) {
  return submitApplication({
    email: email(name),
    name,
    department: "수학",
    phone: "010-0000-0000",
    studentId: "2026-00000",
    background: "",
  });
}
async function member(id: string) {
  return (await getTableFresh("members")).find((m) => m.id === id)!;
}

beforeEach(async () => {
  fixedAudit.id = null;
  env.ADMINS_EMAILS = "";
  __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  for (const table of [
    "members",
    "private-info",
    "registrations",
    "applications",
    "legacy-private-info",
    "legacy-members",
    "studies",
  ])
    await invalidateCache(`table_${table}`);
  for (const name of ["a", "b", "c"])
    await approveApplication((await apply(name)).id);
  const rows = await getTableFresh("members");
  ids = Object.fromEntries(rows.map((m) => [m.name, m.id]));
  await mutate("members", (members) =>
    members.map((m) => ({ ...m, isAdmin: m.name !== "c" })),
  );
});

describe("current authority survives neither revocation nor withdrawal", () => {
  it.each(["a", "c"])(
    "rejects a revoked administrator granting %s from pre-revocation context",
    async (target) => {
      const stale = await resolveMember(email("a"));
      expect(stale?.isAdmin).toBe(true);
      await changeAdmin(ids.a, false, ids.b);
      expect((await member(ids.a)).isAdmin).toBe(false);
      await expect(
        changeAdmin(ids[target], true, stale!.memberId),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect((await member(ids[target])).isAdmin).toBe(false);
    },
  );

  it("allows a current administrator to grant another member", async () => {
    await changeAdmin(ids.c, true, ids.b);
    expect((await member(ids.c)).isAdmin).toBe(true);
  });

  it("withdrawal clears administrator authority while another active administrator remains", async () => {
    await requestWithdrawal(ids.a, confirmation("a"), actorFor(ids.a));
    expect(await member(ids.a)).toMatchObject({
      status: "withdrawn",
      isAdmin: false,
    });
    expect(await member(ids.b)).toMatchObject({
      status: "associate",
      isAdmin: true,
    });
  });

  it("denies the admin zone to a withdrawn record even if legacy isAdmin remains true", () => {
    expect(
      decide("/(admin)/admin", {
        hasSession: true,
        hasApplication: false,
        pathname: "/admin",
        method: "GET",
        member: {
          memberId: ids.a,
          privateInfoId: null,
          name: "a",
          status: "withdrawn",
          isAdmin: true,
          isAlumni: true,
          registered: true,
          capabilities: [],
        },
      }).type,
    ).not.toBe("allow");
  });

  it("rejects withdrawal by the last active administrator without changing that record", async () => {
    await requestWithdrawal(ids.a, confirmation("a"), actorFor(ids.a));
    await expect(
      requestWithdrawal(ids.b, confirmation("b"), actorFor(ids.b)),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await member(ids.b)).toMatchObject({
      status: "associate",
      isAdmin: true,
      withdrawal: null,
    });
  });

  it("cancellation restores membership without restoring administrator authority", async () => {
    await requestWithdrawal(ids.a, confirmation("a"), actorFor(ids.a));
    await cancelWithdrawal(ids.a, actorFor(ids.a));
    expect(await member(ids.a)).toMatchObject({
      status: "associate",
      isAdmin: false,
      withdrawal: null,
    });
  });

  it("rejects withdrawn administrator writes even with a pre-withdrawal actor", async () => {
    const stale = await resolveMember(email("a"));
    await requestWithdrawal(ids.a, confirmation("a"), actorFor(ids.a));
    await expect(
      changeAdmin(ids.c, true, stale!.memberId),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await member(ids.c)).isAdmin).toBe(false);
  });
});

describe("bootstrap stamping is limited to first member creation", () => {
  it("does not resurrect revoked authority when an existing env-listed member re-registers", async () => {
    env.ADMINS_EMAILS = email("a");
    await changeAdmin(ids.a, false, ids.b);
    await approveApplication((await apply("a")).id);
    expect(await member(ids.a)).toMatchObject({ isAdmin: false });
    expect(
      (await getTableFresh("members")).filter((m) => m.id === ids.a),
    ).toHaveLength(1);
  });

  it("preserves existing current administrator authority during re-registration", async () => {
    await approveApplication((await apply("b")).id);
    expect((await member(ids.b)).isAdmin).toBe(true);
  });

  it("retains bootstrap administrator stamping for a newly created member", async () => {
    env.ADMINS_EMAILS = email("new-bootstrap");
    await approveApplication((await apply("new-bootstrap")).id);
    expect(
      (await getTableFresh("members")).find((m) => m.name === "new-bootstrap"),
    ).toMatchObject({ isAdmin: true, status: "associate" });
  });
});

describe("execution member resolution after a remote commit", () => {
  it("does not reuse a warmed administrator grant after the stored member was revoked", async () => {
    expect((await resolveMember(email("a")))?.isAdmin).toBe(true);
    const rows = await getTableFresh("members");
    __putRawDoc("table", "members", {
      schemaVersion: 1,
      rows: rows.map((m) => (m.id === ids.a ? { ...m, isAdmin: false } : m)),
    });
    expect(
      (await getTableFresh("members")).find((m) => m.id === ids.a)?.isAdmin,
    ).toBe(false);
    expect((await resolveMember(email("a")))?.isAdmin).toBe(false);
  });

  it("does not bind the old login after a stored private-info email change", async () => {
    expect((await resolveMember(email("a")))?.memberId).toBe(ids.a);
    const rows = await getTableFresh("private-info");
    __putRawDoc("table", "private-info", {
      schemaVersion: 1,
      rows: rows.map((info) =>
        info.memberId === ids.a
          ? { ...info, email: "replacement@example.invalid" }
          : info,
      ),
    });
    expect(await resolveMember(email("a"))).toBeNull();
    expect((await resolveMember("replacement@example.invalid"))?.memberId).toBe(
      ids.a,
    );
  });
});

describe("login-key edits bind current authority", () => {
  it("rejects a revoked administrator replacing another administrator login", async () => {
    const stale = actorFor(ids.a);
    await changeAdmin(ids.a, false, ids.b);
    await expect(
      updatePrivateInfo(ids.b, { email: "takeover@example.invalid" }, stale),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await resolveMember(email("b")))?.memberId).toBe(ids.b);
    expect(await resolveMember("takeover@example.invalid")).toBeNull();
  });
  it("allows a current administrator to update a normalized unique login", async () => {
    await updatePrivateInfo(
      ids.c,
      { email: " Replacement@Example.Invalid " },
      actorFor(ids.b),
    );
    expect(await resolveMember(email("c"))).toBeNull();
    expect((await resolveMember("replacement@example.invalid"))?.memberId).toBe(
      ids.c,
    );
  });
  it("rejects an actor whose login was changed after its context was captured", async () => {
    const stale = actorFor(ids.a);
    await updatePrivateInfo(
      ids.a,
      { email: "changed@example.invalid" },
      actorFor(ids.b),
    );
    await expect(
      updatePrivateInfo(ids.b, { email: "takeover@example.invalid" }, stale),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("administrator grant transaction boundaries", () => {
  it("rolls back a revocation when its audit insert fails", async () => {
    fixedAudit.id = "duplicate-authority-audit";
    await changeAdmin(ids.c, true, ids.b);
    await expect(changeAdmin(ids.c, false, ids.b)).rejects.toThrow();
    expect((await member(ids.c)).isAdmin).toBe(true);
  });
  it("rejects an actor carrying another member's login digest", async () => {
    await expect(
      setAdmin(ids.c, true, {
        ...actorFor(ids.a),
        emailHash: actorFor(ids.c).emailHash,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await member(ids.c)).isAdmin).toBe(false);
  });
  it("does not let concurrent withdrawals remove every administrator", async () => {
    const results = await Promise.allSettled([
      requestWithdrawal(ids.a, confirmation("a"), actorFor(ids.a)),
      requestWithdrawal(ids.b, confirmation("b"), actorFor(ids.b)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      (await getTableFresh("members")).filter(
        (m) => m.isAdmin && m.status !== "withdrawn",
      ),
    ).toHaveLength(1);
  });
});
