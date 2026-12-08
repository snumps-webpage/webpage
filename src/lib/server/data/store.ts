import { getSupabase, isMemoryBackend } from "./supabase";

/**
 * The in-process backend, loaded only in development builds: `import.meta.env.DEV`
 * is a build-time constant, so a production build drops this import — and with
 * it PGlite and the migration SQL (≈17 MB in the function, audit LA40-1).
 */
const memory = (): Promise<typeof import("./store-memory")> =>
  import.meta.env.DEV
    ? import("./store-memory")
    : Promise.reject(
        new Error("the memory backend is not in production builds"),
      );

/**
 * The document seam (SUPABASE-MIGRATION-SPEC §2-3): Postgres as a version-CAS
 * JSONB document store — a deliberate choice for this ~605-row scale; the
 * relational normalization is a separate milestone. One row per table
 * envelope (app_tables) / per-event attendance queue (app_queues), plus the
 * append-only audit_log. Everything above goes through tables.ts / audit.ts.
 *
 * DATA_BACKEND=memory delegates every call to ./store-memory — a runtime dev
 * backend, and the same module vitest swaps in via vi.mock.
 */

export type DocKind = "table" | "queue";

export interface StoredDoc {
  doc: unknown;
  version: number;
}

export interface BatchTableEntry {
  exists: boolean;
  version: number | null;
  changed: boolean;
  doc?: unknown;
}

export interface AuditRow {
  id: string;
  at: string;
  actor: string;
  action: string;
  target_tb: string;
  target_id: string;
  detail: Record<string, unknown> | null;
}

const TABLE_OF: Record<DocKind, "app_tables" | "app_queues"> = {
  table: "app_tables",
  queue: "app_queues",
};
const PK_OF: Record<DocKind, "name" | "event_id"> = {
  table: "name",
  queue: "event_id",
};

export async function readDoc(
  kind: DocKind,
  key: string,
): Promise<StoredDoc | null> {
  if (isMemoryBackend()) return (await memory()).readDoc(kind, key);
  const { data, error } = await getSupabase()
    .from(TABLE_OF[kind])
    .select("doc, version")
    .eq(PK_OF[kind], key)
    .maybeSingle();
  if (error)
    throw new Error(`readDoc(${kind}, ${key}) failed: ${error.message}`);
  if (!data) return null;
  return { doc: data.doc, version: Number(data.version) };
}

export async function readVersion(
  kind: DocKind,
  key: string,
): Promise<number | null> {
  if (isMemoryBackend()) return (await memory()).readVersion(kind, key);
  const { data, error } = await getSupabase()
    .from(TABLE_OF[kind])
    .select("version")
    .eq(PK_OF[kind], key)
    .maybeSingle();
  if (error)
    throw new Error(`readVersion(${kind}, ${key}) failed: ${error.message}`);
  return data ? Number(data.version) : null;
}

/**
 * Conditional batched read for multiple `app_tables` entries in a single RPC RTT.
 * Unchanged tables omit `doc` over the wire; changed/missing tables resolve in
 * the same single round-trip without a follow-up `readDoc`.
 */
export async function readTablesBatch(
  known: Record<string, number | null>,
): Promise<Record<string, BatchTableEntry>> {
  if (isMemoryBackend()) return (await memory()).readTablesBatch(known);
  const { data, error } = await getSupabase().rpc("flow_read_tables", {
    p: { known },
  });
  if (error) {
    throw new Error(`readTablesBatch failed: ${error.message}`);
  }
  const tables = (data as { tables?: Record<string, BatchTableEntry> } | null)
    ?.tables;
  return tables ?? {};
}

export async function writeDocIf(
  kind: DocKind,
  key: string,
  doc: unknown,
  expectedVersion: number | null,
): Promise<boolean> {
  if (isMemoryBackend())
    return (await memory()).writeDocIf(kind, key, doc, expectedVersion);
  const table = getSupabase().from(TABLE_OF[kind]);
  if (expectedVersion === null) {
    // CREATE: insert; a primary-key conflict (23505) means someone won the race.
    const { data, error } = await table
      .insert({ [PK_OF[kind]]: key, version: 1, doc })
      .select();
    if (error) {
      if (error.code === "23505") return false;
      throw new Error(
        `writeDocIf create(${kind}, ${key}) failed: ${error.message}`,
      );
    }
    return (data?.length ?? 0) > 0;
  }
  // UPDATE with version CAS. PostgREST cannot express version=version+1, so the
  // client writes expectedVersion+1 — identical semantics under the WHERE guard.
  const { data, error } = await table
    .update({ doc, version: expectedVersion + 1 })
    .eq(PK_OF[kind], key)
    .eq("version", expectedVersion)
    .select();
  if (error)
    throw new Error(
      `writeDocIf update(${kind}, ${key}) failed: ${error.message}`,
    );
  return (data?.length ?? 0) > 0; // 0 rows → CAS lost
}

/**
 * PostgREST cuts a response at the project's "Max rows" (1000 by default)
 * without an error, and app_queues only grows (one row per event, removed only
 * with the event) — so the listing pages, in a fixed order so no page skips or
 * repeats a row (audit LA40-2). The page must not exceed Max rows: a page cut
 * short by the server would read as the last one.
 */
const QUEUE_PAGE_SIZE = 1000;

export async function listQueueIds(): Promise<string[]> {
  if (isMemoryBackend()) return (await memory()).listQueueIds();
  const out: string[] = [];
  for (let from = 0; ; from += QUEUE_PAGE_SIZE) {
    const { data, error } = await getSupabase()
      .from("app_queues")
      .select("event_id")
      .order("event_id")
      .range(from, from + QUEUE_PAGE_SIZE - 1);
    if (error) throw new Error(`listQueueIds failed: ${error.message}`);
    const page = (data ?? []) as { event_id: string }[];
    for (const r of page) out.push(r.event_id);
    if (page.length < QUEUE_PAGE_SIZE) return out;
  }
}

/**
 * Calls a read-only flow function `flow_*(p jsonb) returns jsonb` (indexed
 * relational lookups, batched table reads). Separated from `rpc()` so test
 * harnesses can distinguish read outages from write outages.
 */
export async function readRpc<T>(fn: string, args: unknown): Promise<T> {
  if (isMemoryBackend()) return (await memory()).readRpc<T>(fn, args);
  const { data, error } = await getSupabase().rpc(fn, { p: args ?? {} });
  if (error)
    throw Object.assign(new Error(error.message), {
      detail: error.details || undefined,
      pgCode: error.code || undefined,
    });
  return data as T;
}

/**
 * Calls a multi-document flow function `flow_*(p jsonb) returns jsonb`
 * (docs/spec/ATOMIC-FLOWS.md). A RAISEd app error code arrives as the error
 * message; callers go through data/flows.ts, which maps it to AppError.
 */
export async function rpc<T>(fn: string, args: unknown): Promise<T> {
  if (isMemoryBackend()) return (await memory()).rpc<T>(fn, args);
  const { data, error } = await getSupabase().rpc(fn, { p: args ?? {} });
  // `details` carries a RAISE's DETAIL (a flow's reason for its code)
  if (error)
    throw Object.assign(new Error(error.message), {
      detail: error.details || undefined,
      pgCode: error.code || undefined,
    });
  return data as T;
}

export async function insertAuditRow(row: AuditRow): Promise<void> {
  if (isMemoryBackend()) return (await memory()).insertAuditRow(row);
  const { error } = await getSupabase().from("audit_log").insert(row);
  if (error)
    throw new Error(`insertAuditRow(${row.action}) failed: ${error.message}`);
}
