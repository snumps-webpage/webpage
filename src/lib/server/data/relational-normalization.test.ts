// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$env/dynamic/private", () => ({ env: {} }));
vi.mock("./store", () => import("./store-memory"));

import {
  __putRawDoc,
  __reset,
  __setReadsFail,
  __sql,
  readRpc,
} from "./store-memory";
import {
  _resetDataLayerForTests,
  listPendingQueues,
  mutate,
  mutateQueue,
} from "./tables";
import {
  hasApplication,
  resolveMember,
} from "$lib/server/guards/resolve-member";
import { invalidateCache } from "$lib/server/cache";
import { AppError } from "$lib/server/core/errors";
import { newId } from "$lib/server/core/id";
import { currentTerm } from "$lib/server/core/semester";
import { nowKstIso } from "$lib/server/core/time";

const MIGRATION_SQL = readFileSync(
  "supabase/migrations/20261208020000_relational_normalization.sql",
  "utf8",
);

const EXPECTED_REL_TABLES = [
  "rel_members",
  "rel_legacy_members",
  "rel_private_info",
  "rel_legacy_private_info",
  "rel_registrations",
  "rel_applications",
  "rel_role_titles",
  "rel_executive_profiles",
  "rel_seminar_series",
  "rel_seminars",
  "rel_seminar_requests",
  "rel_speakers",
  "rel_studies",
  "rel_study_requests",
  "rel_activities",
  "rel_events",
  "rel_gallery_dinner",
  "rel_mail_templates",
  "rel_mail_rules",
  "rel_mail_rule_history",
  "rel_mail_variables",
  "rel_mail_broadcasts",
  "rel_mail_broadcast_drafts",
  "rel_attendance_records",
] as const;

beforeEach(async () => {
  await __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  await Promise.all([
    invalidateCache("table_members"),
    invalidateCache("table_private-info"),
    invalidateCache("table_registrations"),
    invalidateCache("table_applications"),
    invalidateCache("table_events"),
    invalidateCache("table_mail-rule-history"),
  ]);
});

afterEach(() => {
  __setReadsFail(false);
});

describe("relational Postgres normalization (Phase 1)", () => {
  it("creates all 24 rel_* tables with deny-all RLS enabled", async () => {
    const rows = await __sql<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'rel_%'
        order by c.relname`,
    );
    expect(rows.map((r) => r.relname).sort()).toEqual(
      [...EXPECTED_REL_TABLES].sort(),
    );
    expect(rows.every((r) => r.relrowsecurity === true)).toBe(true);
  });

  it("synchronizes table mutations and deletes transactionally into rel_* tables", async () => {
    const m1 = newId();
    const m2 = newId();
    const now = nowKstIso();

    await mutate("members", () => [
      {
        id: m1,
        name: "김정규",
        department: "수리과학부",
        joinedAt: "2026-03-01",
        status: "regular",
        statusChangedAt: now,
        withdrawal: null,
        isAlumni: false,
        alumniRevoked: false,
        alumniRevocationReason: null,
        roles: [],
        isAdmin: true,
        publicContact: null,
        project: null,
        legacyMemberId: null,
        sourceRequestId: null,
      },
      {
        id: m2,
        name: "박준회",
        department: "통계학과",
        joinedAt: "2026-03-02",
        status: "associate",
        statusChangedAt: now,
        withdrawal: null,
        isAlumni: false,
        alumniRevoked: false,
        alumniRevocationReason: null,
        roles: [],
        isAdmin: false,
        publicContact: null,
        project: null,
        legacyMemberId: null,
        sourceRequestId: null,
      },
    ]);

    const afterInsert = await __sql<{ id: string; is_admin: boolean }>(
      `select id, is_admin from rel_members order by id`,
    );
    expect(afterInsert).toHaveLength(2);
    expect(afterInsert.find((r) => r.id === m1)?.is_admin).toBe(true);

    // Update m1 and delete m2
    await mutate("members", (rows) =>
      rows
        .filter((r) => r.id === m1)
        .map((r) => ({ ...r, name: "김수정", isAdmin: false })),
    );

    const afterUpdate = await __sql<{
      id: string;
      name: string;
      is_admin: boolean;
    }>(`select id, name, is_admin from rel_members`);
    expect(afterUpdate).toEqual([{ id: m1, name: "김수정", is_admin: false }]);

    // mail-rule-history uses `event` as its PK
    await mutate("mail-rule-history", () => [
      { event: "application.approved", rules: [], updatedAt: now },
    ]);
    const hist = await __sql<{ event: string }>(
      `select event from rel_mail_rule_history`,
    );
    expect(hist).toEqual([{ event: "application.approved" }]);
  });

  it("leaves tables it does not project (charter-*) to the document write alone", async () => {
    // app_sync_relational_table branches on known names; any other name is a
    // no-op, so the charter tables (not rel_* targets) must still write.
    const [{ n }] = await __sql<{ n: number }>(
      `select count(*)::int as n from pg_trigger
        where tgname = 'trg_app_tables_sync_rel' and not tgisinternal and tgenabled <> 'D'`,
    );
    expect(n).toBe(1);
    const relCounts = () =>
      __sql<{ c: number }>(
        `select (select count(*) from rel_members)::int + (select count(*) from rel_events)::int as c`,
      );
    const before = await relCounts();
    await mutate("charter-documents", () => [
      {
        id: "charter",
        kind: "charter",
        title: "회칙",
        basisNodeId: null,
        order: 0,
      },
    ]);
    await mutate("charter-editions", () => [
      {
        id: "e1",
        documentId: "charter",
        amendmentId: null,
        promulgatedAt: null,
        effectiveAt: null,
        body: [
          {
            id: "a1",
            kind: "article",
            title: "목적",
            text: [{ t: "목적" }],
            children: [],
          },
        ],
        addenda: [],
      },
    ]);
    await __sql(`delete from app_tables where name = 'charter-editions'`);
    const docs = await __sql<{ name: string }>(
      `select name from app_tables where name like 'charter-%' order by name`,
    );
    expect(docs).toEqual([{ name: "charter-documents" }]);
    expect(await relCounts()).toEqual(before);
  });

  it("ignores malformed raw docs in sync triggers without crashing", async () => {
    await __putRawDoc("table", "gallery-dinner", {
      schemaVersion: 99,
      rows: [{ id: "broken" }],
    });
    const rows = await __sql<{ id: string }>(
      `select id from rel_gallery_dinner`,
    );
    expect(rows).toEqual([]);
  });

  it("clears the projection when a document envelope becomes malformed", async () => {
    await __putRawDoc("table", "private-info", {
      schemaVersion: 1,
      rows: [{ id: "i1", memberId: "m1", email: "a@snu.ac.kr" }],
    });
    await __putRawDoc("queue", "ev1", {
      schemaVersion: 1,
      rows: [{ id: "r1", eventId: "ev1", status: "pending" }],
    });
    await __putRawDoc("queue", "ev2", {
      schemaVersion: 1,
      rows: [{ id: "r2", eventId: "ev2", status: "pending" }],
    });
    expect(await __sql(`select id from rel_private_info`)).toHaveLength(1);
    expect(await __sql(`select id from rel_attendance_records`)).toHaveLength(
      2,
    );

    // The stale rows must not keep answering login lookups.
    await __putRawDoc("table", "private-info", {
      schemaVersion: 99,
      rows: [{ id: "i1", memberId: "m1", email: "a@snu.ac.kr" }],
    });
    await __putRawDoc("queue", "ev1", { schemaVersion: 1, rows: "broken" });

    expect(await __sql(`select id from rel_private_info`)).toEqual([]);
    expect(
      await readRpc<{ found: boolean }>("flow_resolve_member_by_email", {
        email: "a@snu.ac.kr",
        term: currentTerm(),
      }),
    ).toEqual({ found: false });
    // Only the malformed queue is cleared.
    expect(await __sql(`select id from rel_attendance_records`)).toEqual([
      { id: "r2" },
    ]);
  });

  it("projects an out-of-range sessionNo as null instead of failing the write", async () => {
    await __putRawDoc("table", "seminars", {
      schemaVersion: 1,
      rows: [
        { id: "big", sessionNo: 99999999999 },
        { id: "max9", sessionNo: 999999999 },
      ],
    });
    await __putRawDoc("table", "events", {
      schemaVersion: 1,
      rows: [{ id: "big", sessionNo: 2147483648 }],
    });
    expect(
      await __sql(`select id, session_no from rel_seminars order by id`),
    ).toEqual([
      { id: "big", session_no: null },
      { id: "max9", session_no: 999999999 },
    ]);
    expect(await __sql(`select id, session_no from rel_events`)).toEqual([
      { id: "big", session_no: null },
    ]);
  });

  it("resolves a duplicated email to the lowest private-info id deterministically", async () => {
    const row = (id: string) => ({
      id,
      memberId: `m-${id}`,
      email: "D@snu.ac.kr",
    });
    // "b" is inserted first so physical order differs from id order.
    await __putRawDoc("table", "private-info", {
      schemaVersion: 1,
      rows: [row("b")],
    });
    await __putRawDoc("table", "private-info", {
      schemaVersion: 1,
      rows: [row("b"), row("a")],
    });
    const res = await readRpc<{ info: { id: string } }>(
      "flow_resolve_member_by_email",
      { email: "d@snu.ac.kr", term: currentTerm() },
    );
    expect(res.info.id).toBe("a");
  });

  it("re-running the migration keeps the sync triggers and the projection", async () => {
    const triggers = () =>
      __sql<{ tgname: string; oid: number }>(
        `select tgname, oid::int as oid from pg_trigger
          where tgname in ('trg_app_tables_sync_rel', 'trg_app_queues_sync_rel')
            and not tgisinternal
          order by tgname`,
      );
    const counts = () =>
      __sql(
        `select (select count(*)::int from rel_members) as members,
                (select count(*)::int from rel_attendance_records) as records`,
      );
    await __putRawDoc("table", "members", {
      schemaVersion: 1,
      rows: [{ id: "m1" }, { id: "m2" }],
    });
    await __putRawDoc("queue", "ev1", {
      schemaVersion: 1,
      rows: [{ id: "r1", eventId: "ev1", status: "pending" }],
    });
    const before = await triggers();
    expect(before.map((t) => t.tgname)).toEqual([
      "trg_app_queues_sync_rel",
      "trg_app_tables_sync_rel",
    ]);

    await __sql(
      `do $replay$ begin execute $file$${MIGRATION_SQL}$file$; end $replay$`,
    );

    // Same oids: the triggers were never dropped, so no write could slip past.
    expect(await triggers()).toEqual(before);
    expect(await counts()).toEqual([{ members: 2, records: 1 }]);
    await __sql(`select app_sync_relational_all()`);
    await __sql(`select app_sync_relational_all()`);
    expect(await counts()).toEqual([{ members: 2, records: 1 }]);

    // The triggers still project writes after the re-run.
    await __putRawDoc("table", "members", {
      schemaVersion: 1,
      rows: [{ id: "m1" }],
    });
    expect(await counts()).toEqual([{ members: 1, records: 1 }]);
  });

  it("backfill holds a writer-blocking lock on both document tables", async () => {
    // Session-level lock view inside one transaction: the lock the backfill
    // takes must still be held after the function returns.
    await __sql(`begin`);
    try {
      await __sql(`select app_sync_relational_all()`);
      const rows = await __sql<{ relname: string }>(
        `select c.relname from pg_locks l join pg_class c on c.oid = l.relation
          where l.pid = pg_backend_pid() and l.granted
            and l.mode = 'ShareRowExclusiveLock'
          order by c.relname`,
      );
      expect(rows.map((r) => r.relname)).toEqual(["app_queues", "app_tables"]);
    } finally {
      await __sql(`rollback`);
    }
  });

  it("grants service_role table privileges on every rel_* table", async () => {
    await __sql(`do $$ declare r text; begin
      foreach r in array array['anon', 'authenticated', 'service_role'] loop
        if not exists (select 1 from pg_roles where rolname = r) then
          execute format('create role %I', r);
        end if;
      end loop;
    end $$`);
    await __sql(
      `do $replay$ begin execute $file$${MIGRATION_SQL}$file$; end $replay$`,
    );
    const rows = await __sql<{ relname: string; ok: boolean }>(
      `select c.relname,
              has_table_privilege('service_role', c.oid, 'select')
              and has_table_privilege('service_role', c.oid, 'insert')
              and has_table_privilege('service_role', c.oid, 'update')
              and has_table_privilege('service_role', c.oid, 'delete') as ok
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and left(c.relname, 4) = 'rel_'`,
    );
    expect(rows).toHaveLength(EXPECTED_REL_TABLES.length);
    expect(rows.filter((r) => !r.ok)).toEqual([]);
  });

  it("resolves members and applications via indexed RPCs", async () => {
    const memberId = newId();
    const infoId = newId();
    const now = nowKstIso();

    await mutate("members", () => [
      {
        id: memberId,
        name: "이회원",
        department: "수리과학부",
        joinedAt: "2026-03-01",
        status: "regular",
        statusChangedAt: now,
        withdrawal: null,
        isAlumni: false,
        alumniRevoked: false,
        alumniRevocationReason: null,
        roles: [],
        isAdmin: false,
        publicContact: null,
        project: null,
        legacyMemberId: null,
        sourceRequestId: null,
      },
    ]);
    await mutate("private-info", () => [
      {
        id: infoId,
        memberId,
        email: "Alice@SNU.ac.kr",
        phone: "010-1111-2222",
        background: "",
        studentId: "2026-12345",
        mailPrefs: { announcements: true },
        hidePublicPhone: false,
        sourceRequestId: null,
      },
    ]);

    const unregistered = await resolveMember("  alice@snu.ac.kr ");
    expect(unregistered).toMatchObject({
      memberId,
      privateInfoId: infoId,
      name: "이회원",
      registered: false,
      isAdmin: false,
    });

    await mutate("registrations", () => [
      {
        id: newId(),
        memberId,
        term: currentTerm(),
        registeredAt: now,
        sourceRequestId: null,
      },
    ]);

    const registered = await resolveMember("ALICE@SNU.AC.KR");
    expect(registered?.registered).toBe(true);
    expect(registered?.capabilities.length).toBeGreaterThan(0);

    await mutate("applications", () => [
      {
        id: newId(),
        name: "신규지원",
        email: "Applicant@snu.ac.kr",
        phone: "010-9999-8888",
        department: "수리과학부",
        studentId: "2026-00001",
        background: "",
        createdAt: now,
      },
    ]);

    expect(await hasApplication("applicant@snu.ac.kr")).toBe(true);
    expect(await hasApplication("unknown@snu.ac.kr")).toBe(false);

    __setReadsFail(true);
    await expect(resolveMember("alice@snu.ac.kr")).rejects.toSatisfy(
      (e) => e instanceof AppError && e.code === "SERVICE_UNAVAILABLE",
    );
    await expect(hasApplication("applicant@snu.ac.kr")).rejects.toSatisfy(
      (e) => e instanceof AppError && e.code === "SERVICE_UNAVAILABLE",
    );
  });

  it("queries pending attendance and events by pathId via indexed RPCs", async () => {
    const e1 = newId();
    const e2 = newId();
    const now = nowKstIso();

    await mutateQueue(e1, () => [
      {
        id: "r1",
        memberId: "m1",
        eventId: e1,
        startTime: now,
        endTime: null,
        status: "pending",
      },
      {
        id: "r2",
        memberId: "m2",
        eventId: e1,
        startTime: now,
        endTime: now,
        status: "approved",
      },
    ]);
    await mutateQueue(e2, () => [
      {
        id: "r3",
        memberId: "m3",
        eventId: e2,
        startTime: now,
        endTime: null,
        status: "rejected",
      },
    ]);

    const pending = await listPendingQueues();
    expect(pending).toHaveLength(1);
    expect(pending[0].eventId).toBe(e1);
    expect(pending[0].rows.map((r) => r.id)).toEqual(["r1"]);

    // Indexed event lookup by pathId
    const evId = newId();
    await mutate("events", () => [
      {
        id: evId,
        title: "정기 세미나",
        date: { start: now, end: null },
        type: "세미나",
        status: "active",
        pathId: "path-xyz-123",
        attendCode: "code-999",
        activityId: newId(),
        applicantIds: [],
        presenterIds: [],
        studyId: null,
        sessionNo: null,
        autoGenerated: false,
        sourceRequestId: null,
      },
    ]);

    const found = await readRpc<{ event: { id: string } | null }>(
      "flow_get_event_by_path",
      { pathId: "path-xyz-123" },
    );
    expect(found.event?.id).toBe(evId);

    const missing = await readRpc<{ event: { id: string } | null }>(
      "flow_get_event_by_path",
      { pathId: "does-not-exist" },
    );
    expect(missing.event).toBeNull();

    // Idempotent backfill keeps row counts identical
    await __sql(`select app_sync_relational_all()`);
    const afterBackfill = await listPendingQueues();
    expect(afterBackfill[0].rows.map((r) => r.id)).toEqual(["r1"]);
  });
});
