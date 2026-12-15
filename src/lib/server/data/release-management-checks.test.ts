// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { __putRawDoc, __reset, __sql } from "./store-memory";

const script = readFileSync("scripts/ops/release-prod.sh", "utf8");
const sql = script.match(
  /write_check_sql\(\) \{\s+cat > "\$1" << 'SQL'\n([\s\S]*?)\nSQL/,
)![1];
// The expected values the script compares against: `key: number | boolean`.
const want: Record<string, unknown> = Object.fromEntries(
  script
    .match(/const want = \{([^}]*)\};/)![1]
    .split(",")
    .map((pair) => pair.split(":").map((part) => part.trim()))
    .map(([key, value]) => [
      key,
      value === "true" || value === "false" ? value === "true" : Number(value),
    ]),
);
// The preflight is one statement returning one row (the CLI shows only the
// last statement's result).
const preflight = readFileSync(
  "scripts/ops/authorization-preflight.sql",
  "utf8",
);
const preflightRow = async () => {
  const rows = await __sql<Record<string, unknown>>(preflight);
  expect(rows).toHaveLength(1);
  return rows[0];
};
const put = (name: string, rows: unknown[]) =>
  __putRawDoc("table", name, { schemaVersion: 1, rows });

beforeEach(async () => {
  await __reset();
  await __sql(`do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
      create role service_role;
    end if;
  end $$`);
});

describe("production release management checks", () => {
  it("matches the actual migrated flow count and rejects anonymous admin-flow execution", async () => {
    const [row] = await __sql<Record<string, unknown>>(sql);
    const expectedCount = Number(
      script.match(/const want = \{ flow_fns: (\d+)/)![1],
    );
    expect(Number(row.flow_fns)).toBe(expectedCount);
    expect(row.admin_anon_can_exec).toBe(false);
    expect(row.admin_authenticated_can_exec).toBe(false);
  });

  it("detects anonymous authority RPC access before accepting a release", async () => {
    await __sql(
      "grant execute on function flow_set_admin_authorized(jsonb) to anon",
    );
    try {
      const [row] = await __sql<Record<string, unknown>>(sql);
      expect(row.authority_anon_can_exec).toBe(true);
    } finally {
      await __sql(
        "revoke execute on function flow_set_admin_authorized(jsonb) from anon",
      );
    }
  });

  it("accepts the relational projection only with triggers, service_role writes and matching row counts", async () => {
    // The role is created after the migrations ran, so re-run the file the
    // way step 9 does to apply its guarded grants.
    const migration = readFileSync(
      "supabase/migrations/20261208020000_relational_normalization.sql",
      "utf8",
    );
    await __sql(
      `do $replay$ begin execute $file$${migration}$file$; end $replay$`,
    );
    await put("members", [{ id: "m1" }, { id: "m2" }]);
    await put("private-info", [{ id: "i1", memberId: "m1" }]);
    await put("registrations", [{ id: "r1" }]);
    await put("applications", []);
    const rel = (row: Record<string, unknown>) => ({
      rel_sync_triggers: Number(row.rel_sync_triggers),
      rel_service_can_write: row.rel_service_can_write,
      rel_count_mismatches: Number(row.rel_count_mismatches),
    });
    const [ok] = await __sql<Record<string, unknown>>(sql);
    expect(rel(ok)).toEqual({
      rel_sync_triggers: 2,
      rel_service_can_write: true,
      rel_count_mismatches: 0,
    });
    expect(rel(want)).toEqual(rel(ok));

    // Break each property underneath the triggers.
    await __sql("delete from rel_members where id = 'm2'");
    await __sql("truncate rel_registrations");
    await __sql("revoke delete on rel_members from service_role");
    await __sql(
      "alter table app_queues disable trigger trg_app_queues_sync_rel",
    );
    try {
      const [bad] = await __sql<Record<string, unknown>>(sql);
      expect(rel(bad)).toEqual({
        rel_sync_triggers: 1,
        rel_service_can_write: false,
        rel_count_mismatches: 2,
      });
    } finally {
      await __sql(
        "alter table app_queues enable trigger trg_app_queues_sync_rel",
      );
      await __sql("grant delete on rel_members to service_role");
    }
  });

  it("preflight counts admins whose private-info binding would pass app_require_actor", async () => {
    const admin = (id: string, status = "regular") => ({
      id,
      isAdmin: true,
      status,
    });
    await put("members", [
      admin("ok"),
      admin("no-info"),
      admin("two-rows"),
      admin("shared-email"),
      admin("gone", "withdrawn"),
      { id: "plain", isAdmin: false, status: "regular" },
    ]);
    await put("private-info", [
      { id: "1", memberId: "ok", email: "ok@snu.ac.kr" },
      { id: "2", memberId: "two-rows", email: "a@snu.ac.kr" },
      { id: "3", memberId: "two-rows", email: "b@snu.ac.kr" },
      { id: "4", memberId: "shared-email", email: "Dup@snu.ac.kr " },
      { id: "5", memberId: "plain", email: "dup@snu.ac.kr" },
    ]);
    const row = await preflightRow();
    expect(row.bypasses_rls).toBe(true);
    expect(Number(row.app_tables_visible)).toBeGreaterThan(0);
    expect(Number(row.active_admins)).toBe(4);
    expect(row.withdrawn_admin_ids).toEqual(["gone"]);
    expect(Number(row.active_admins_bound)).toBe(1);
    expect(Number(row.active_admins_unbound)).toBe(3);
    expect(row.unbound_admin_ids).toEqual([
      "no-info",
      "shared-email",
      "two-rows",
    ]);
    expect(Number(row.duplicate_private_info_emails)).toBe(1);
    // With every migration applied the live body is the later speakers
    // wrapper, so this is false here. It is true only before the release.
    expect(Number(row.approve_seminar_request_fns)).toBe(1);
    expect(row.approve_seminar_request_series_aware).toBe(false);
    expect(row.invalid_open_study_organizers).toEqual([]);
    const fns = row.authority_functions as {
      anon_execute: boolean;
      authenticated_execute: boolean;
    }[];
    expect(fns.length).toBeGreaterThan(0);
    expect(fns.every((f) => !f.anon_execute && !f.authenticated_execute)).toBe(
      true,
    );
    const [inner] = await __sql<{ aware: boolean }>(
      `select prosrc like '%without_series%' as aware from pg_proc
        where proname = 'app_approve_seminar_request_without_speakers'`,
    );
    expect(inner.aware).toBe(true);
  });

  it("detects missing and dangling seminar-series links before accepting a release", async () => {
    await put("seminar-series", [{ id: "series" }]);
    await put("seminars", [
      { id: "ok", seriesId: "series", sessionNo: 1 },
      { id: "missing" },
      { id: "dangling", seriesId: "gone", sessionNo: 1 },
    ]);
    const [row] = await __sql<Record<string, unknown>>(sql);
    expect(Number(row.sem_bad_series)).toBe(2);
    expect(Number(row.sem_duplicate_session_slots)).toBe(0);
  });

  it("detects duplicate session numbers inside a series, allowing the same number across series", async () => {
    await put("seminar-series", [{ id: "one" }, { id: "two" }]);
    await put("seminars", [
      { id: "a", seriesId: "one", sessionNo: 1 },
      { id: "b", seriesId: "one", sessionNo: 1 },
      { id: "c", seriesId: "two", sessionNo: 1 },
    ]);
    const [row] = await __sql<Record<string, unknown>>(sql);
    expect(Number(row.sem_bad_series)).toBe(0);
    expect(Number(row.sem_duplicate_session_slots)).toBe(1);
  });
});
