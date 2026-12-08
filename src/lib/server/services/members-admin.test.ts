import { currentTerm } from "$lib/server/core/semester";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$env/dynamic/private", () => ({ env: {} }));

vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);

import { __auditRows, __reset } from "$lib/server/data/store-memory";
import {
  _resetDataLayerForTests,
  getTable,
  mutate,
} from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { newId } from "$lib/server/core/id";
import { nowKstIso, toKstIso } from "$lib/server/core/time";
import { AppError } from "$lib/server/core/errors";
import type { Member } from "$lib/server/data/schemas";
import {
  getWithdrawnPending,
  holdWithdrawal,
  releaseWithdrawalHold,
  revokeAlumni,
  setAdmin,
  setStatus,
} from "./members-admin";
import { setOrganizer } from "./records-admin";
import { requestWithdrawal } from "./withdrawal";

const actorFor = (memberId: string) => ({
  kind: "member" as const,
  memberId,
  emailHash: createHash("sha256")
    .update(`${memberId}@example.invalid`.toLowerCase())
    .digest("hex"),
});
async function seedIdentity(memberId: string) {
  await mutate("private-info", (rows) => [
    ...rows,
    {
      id: `p-${memberId}`,
      memberId,
      email: `${memberId}@example.invalid`,
      phone: "",
      background: "",
      studentId: "",
      mailPrefs: { announcements: true },
      hidePublicPhone: false,
      sourceRequestId: null,
    },
  ]);
  await mutate("registrations", (rows) => [
    ...rows,
    {
      id: `r-${memberId}`,
      memberId,
      term: currentTerm(),
      registeredAt: nowKstIso(),
      sourceRequestId: null,
    },
  ]);
}

const makeMember = (over: Partial<Member> = {}): Member => ({
  id: newId(),
  name: "회원",
  department: "수리과학부",
  joinedAt: "2024-03-01",
  status: "associate",
  statusChangedAt: nowKstIso(),
  withdrawal: null,
  isAlumni: false,
  alumniRevoked: false,
  roles: [],
  isAdmin: false,
  publicContact: null,
  alumniRevocationReason: null,
  project: null,
  legacyMemberId: null,
  sourceRequestId: null,
  ...over,
});

async function seedMember(over: Partial<Member> = {}): Promise<Member> {
  const m = makeMember(over);
  await mutate("members", (rows) => [...rows, m]);
  await seedIdentity(m.id);
  return m;
}

const auditKeyCount = async () => (await __auditRows()).length;

beforeEach(async () => {
  __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  for (const t of ["members", "studies", "private-info", "registrations"])
    await invalidateCache(`table_${t}`);
});

describe("status axis (D4 / §1-1)", () => {
  it("promotion to regular grants alumni automatically", async () => {
    const m = await seedMember();
    await setStatus(m.id, "regular", "admin-1");
    const updated = (await getTable("members"))[0];
    expect(updated.status).toBe("regular");
    expect(updated.isAlumni).toBe(true);
  });

  it("revocation is sticky — re-promotion must NOT restore alumni", async () => {
    const m = await seedMember({ status: "regular", isAlumni: true });
    await revokeAlumni(m.id, "유고 처분", "admin-1");
    await setStatus(m.id, "associate", "admin-1");
    await setStatus(m.id, "regular", "admin-1");
    const updated = (await getTable("members"))[0];
    expect(updated.isAlumni).toBe(false);
    expect(updated.alumniRevoked).toBe(true);
  });

  it("revocation without a reason is refused", async () => {
    const m = await seedMember({ status: "regular", isAlumni: true });
    await expect(revokeAlumni(m.id, "  ", "admin-1")).rejects.toSatisfy(
      (e) => e instanceof AppError && e.code === "VALIDATION_FAILED",
    );
  });

  it("audits every status/privilege mutation", async () => {
    const m = await seedMember();
    const before = await auditKeyCount();
    await seedMember({ id: "admin-1", isAdmin: true });
    await setStatus(m.id, "regular", "admin-1");
    await setAdmin(m.id, true, actorFor("admin-1"));
    expect(await auditKeyCount()).toBe(before + 2);
  });
});

describe("admin flag", () => {
  it("refuses self-revocation — the last admin must not vanish", async () => {
    const admin = await seedMember({ isAdmin: true });
    await expect(
      setAdmin(admin.id, false, actorFor(admin.id)),
    ).rejects.toSatisfy((e) => e instanceof AppError && e.code === "CONFLICT");
    await setAdmin(admin.id, true, actorFor(admin.id)); // self no-op grant is fine
  });

  // Two admins revoking each other both passed the self check (each is the
  // other's "someone else") and left none — the invariant is a count, and
  // only SQL could restore it (audit LB25-2).
  it("refuses to revoke the last admin, whoever asks", async () => {
    const a = await seedMember({ isAdmin: true });
    const b = await seedMember({ isAdmin: true });
    const [first, second] = await Promise.allSettled([
      setAdmin(b.id, false, actorFor(a.id)),
      setAdmin(a.id, false, actorFor(b.id)),
    ]);
    const outcomes = [first.status, second.status].sort();
    expect(outcomes).toEqual(["fulfilled", "rejected"]);
    const rejected = [first, second].find((r) => r.status === "rejected");
    expect(
      rejected?.status === "rejected" &&
        rejected.reason instanceof AppError &&
        rejected.reason.code,
    ).toBe("FORBIDDEN");
    const members = await getTable("members");
    expect(members.filter((m) => m.isAdmin)).toHaveLength(1);
  });
});

describe("withdrawal hold (ADM-17)", () => {
  const withdrawn = () =>
    seedMember({
      status: "withdrawn",
      withdrawal: {
        requestedAt: toKstIso(new Date(Date.now() - 10 * 24 * 3600 * 1000)),
        previousStatus: "regular",
        holdBy: null,
        holdAt: null,
      },
    });

  it("hold stops the clock; release restarts it from now", async () => {
    const m = await withdrawn();
    await seedMember({ id: "admin-1", isAdmin: true });
    await holdWithdrawal(m.id, actorFor("admin-1"));
    let updated = (await getTable("members"))[0];
    expect(updated.withdrawal?.holdBy).toBe("admin-1");

    const oldRequestedAt = updated.withdrawal!.requestedAt;
    await releaseWithdrawalHold(m.id, actorFor("admin-1"));
    updated = (await getTable("members"))[0];
    expect(updated.withdrawal?.holdBy).toBeNull();
    expect(updated.withdrawal!.requestedAt > oldRequestedAt).toBe(true); // re-based clock
  });

  it("hold on a non-withdrawn member is CONFLICT", async () => {
    const m = await seedMember();
    await seedMember({ id: "admin-1", isAdmin: true });
    await expect(holdWithdrawal(m.id, actorFor("admin-1"))).rejects.toSatisfy(
      (e) => e instanceof AppError && e.code === "CONFLICT",
    );
  });

  it("dashboard listing shows grace members with deletion date and hold state", async () => {
    await withdrawn();
    const list = await getWithdrawnPending();
    expect(list).toHaveLength(1);
    expect(list[0].held).toBe(false);
    expect(new Date(list[0].deleteAfter).getTime()).toBeGreaterThan(Date.now());
  });
});

describe("admin plenary organizer transfer (§7-4)", () => {
  it("replaces the organizer, clears a pending proposal, records byAdmin history", async () => {
    await seedMember({ id: "m-new" }); // setOrganizer validates the target (review M6)
    const study = {
      id: newId(),
      title: "해석학",
      semester: "26-2",
      textbook: "",
      description: "",
      note: "",
      organizerIds: ["m-old"],
      participantIds: ["m-old"],
      pendingParticipantIds: [],
      pendingTransfer: { toMemberId: "m-elsewhere", requestedAt: nowKstIso() },
      schedule: [],
      transferHistory: [],
      photos: [],
      status: "ongoing" as const,
      sourceRequestId: null,
    };
    await mutate("studies", (rows) => [...rows, study]);

    await seedMember({ id: "admin-1", isAdmin: true });
    await setOrganizer(study.id, "m-new", actorFor("admin-1"));

    const updated = (await getTable("studies"))[0];
    expect(updated.organizerIds).toEqual(["m-new"]);
    expect(updated.pendingTransfer).toBeNull(); // stale proposal cannot undo this later
    expect(updated.participantIds).toContain("m-new");
    expect(updated.transferHistory.at(-1)).toMatchObject({
      from: "m-old",
      to: "m-new",
      byAdmin: true,
    });
  });
});

// Legacy withdrawn administrators do not satisfy the last-active-admin invariant.
// Bootstrap identity also requires validation beyond an actor-id prefix.
describe("the last-admin guard counts admins who can still act", () => {
  it("does not count a withdrawn admin", async () => {
    const actor = await seedMember({ isAdmin: true });
    const target = await seedMember({ isAdmin: true });
    await seedMember({
      isAdmin: true,
      status: "withdrawn",
      withdrawal: {
        requestedAt: nowKstIso(),
        previousStatus: "regular",
        holdBy: null,
        holdAt: null,
      },
    });
    await setAdmin(target.id, false, actorFor(actor.id)); // actor remains
    await expect(
      setAdmin(actor.id, false, actorFor(target.id)),
    ).rejects.toSatisfy((e) => e instanceof AppError && e.code === "FORBIDDEN");
    await expect(
      requestWithdrawal(
        actor.id,
        {
          ackInfo: true,
          ackDataPolicy: true,
          confirmName: actor.name,
        },
        actorFor(actor.id),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await getTable("members")).find((m) => m.id === actor.id),
    ).toMatchObject({ isAdmin: true, status: "associate" });
  });

  it("rejects an unverified env-admin prefix without changing the only administrator", async () => {
    const only = await seedMember({ isAdmin: true });
    await expect(
      setAdmin(only.id, false, {
        kind: "bootstrap",
        memberId: "env-admin-boot",
        emailHash: "0".repeat(64),
        bootstrapEmailHashes: [],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      (await getTable("members")).find((m) => m.id === only.id)?.isAdmin,
    ).toBe(true);
  });
});
