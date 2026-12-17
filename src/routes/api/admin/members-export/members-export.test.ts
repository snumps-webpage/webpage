import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);

import { __auditRows, __reset } from "$lib/server/data/store-memory";
import { _resetDataLayerForTests, mutate } from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { GET } from "./+server";

/**
 * The admin roster download: admins only, one term's registrants or every
 * member, withdrawn members never, every cell a string, and an audit row for
 * each download (scope and row count, no values).
 */

const locals = (isAdmin: boolean) =>
  ({
    member: {
      memberId: isAdmin ? "admin" : "m1",
      privateInfoId: null,
      name: "회원",
      status: "regular",
      isAdmin,
      isAlumni: false,
      registered: true,
      capabilities: [],
    },
    auth: async () => ({ user: { email: "admin@snu.ac.kr", name: "관리자" } }),
  }) as unknown as App.Locals;

const get = (query: string, isAdmin = true) =>
  GET({
    locals: locals(isAdmin),
    url: new URL(`http://localhost/api/admin/members-export?${query}`),
  } as never);

const member = (
  id: string,
  name: string,
  status: "regular" | "associate" | "withdrawn" = "regular",
  isAlumni = false,
) => ({
  id,
  name,
  department: "수리과학부",
  joinedAt: "2026-03-01",
  status,
  statusChangedAt: "2026-03-01T00:00:00+09:00",
  withdrawal: null,
  isAlumni,
  alumniRevoked: false,
  alumniRevocationReason: null,
  roles: [],
  isAdmin: false,
  publicContact: null,
  project: null,
  legacyMemberId: null,
  sourceRequestId: null,
});
const info = (memberId: string, phone: string, studentId: string) => ({
  id: `i-${memberId}`,
  memberId,
  email: `${memberId}@snu.ac.kr`,
  phone,
  background: "",
  studentId,
  mailPrefs: { announcements: true },
  hidePublicPhone: false,
  sourceRequestId: null,
});

beforeEach(async () => {
  await __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  for (const t of ["members", "private-info", "registrations"])
    await invalidateCache(`table_${t}`);
  await mutate("members", () => [
    member("b", "나회원"),
    member("a", "가회원", "associate"),
    member("c", "다동문", "regular", true),
    member("w", "라탈퇴", "withdrawn"),
  ]);
  await mutate("private-info", () => [
    info("a", "010-0123-4567", "2026-00001"),
    info("b", "010-1111-2222", "2025-12345"),
    info("w", "010-9999-9999", "2020-00001"),
  ]);
  await mutate("registrations", () => [
    {
      id: "r1",
      memberId: "a",
      term: "26-2",
      registeredAt: "2026-03-01T00:00:00+09:00",
      sourceRequestId: null,
    },
    {
      id: "r2",
      memberId: "w",
      term: "26-2",
      registeredAt: "2026-03-01T00:00:00+09:00",
      sourceRequestId: null,
    },
    {
      id: "r3",
      memberId: "b",
      term: "26-1",
      registeredAt: "2026-03-01T00:00:00+09:00",
      sourceRequestId: null,
    },
  ]);
});

const sheetOf = async (res: Response) => {
  const buf = Buffer.from(await res.arrayBuffer());
  expect(buf.subarray(0, 2).toString()).toBe("PK");
  const xml = buf.toString("utf8");
  const sheet = xml.slice(
    xml.indexOf("<sheetData>"),
    xml.indexOf("</sheetData>"),
  );
  return [...sheet.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<t xml:space="preserve">(.*?)<\/t>/g)].map(
      (c) => c[1],
    ),
  );
};

describe("GET /api/admin/members-export", () => {
  it("exports one term's registrants, withdrawn members left out", async () => {
    const res = await get("term=26-2");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    expect(res.headers.get("content-disposition")).toContain(
      encodeURIComponent("회원명부-26-2-"),
    );
    expect(await sheetOf(res)).toEqual([
      ["이름", "학과", "이메일", "전화번호", "학번"],
      ["가회원", "수리과학부", "a@snu.ac.kr", "010-0123-4567", "2026-00001"],
    ]);
  });

  it("exports every member but the withdrawn, alumni included, blanks kept blank", async () => {
    const rows = await sheetOf(await get("term=all"));
    expect(rows.slice(1).map((r) => r[0])).toEqual([
      "가회원",
      "나회원",
      "다동문",
    ]);
    expect(rows[3]).toEqual(["다동문", "수리과학부", "", "", ""]);
  });

  it("records each download in the audit log without any values", async () => {
    await get("term=26-2");
    const [row] = (await __auditRows()).filter(
      (r) => r.action === "private-info.export",
    );
    expect(row).toMatchObject({
      actor: "admin",
      target_tb: "private-info",
      target_id: "term:26-2",
    });
    const detail = JSON.stringify(row.detail);
    expect(detail).toContain('"rows":1');
    expect(detail).not.toContain("010-");
    expect(detail).not.toContain("@snu.ac.kr");
  });

  it("refuses a member who is not an admin, and records nothing", async () => {
    const res = await get("term=26-2", false);
    expect(res.status).toBe(404);
    expect(await __auditRows()).toEqual([]);
  });

  it("refuses a missing or malformed term", async () => {
    for (const q of ["", "term=2026", "term=26-3"]) {
      expect((await get(q)).status).toBe(400);
    }
    expect(await __auditRows()).toEqual([]);
  });
});
