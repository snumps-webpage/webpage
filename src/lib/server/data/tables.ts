import type { z } from "zod";
import { AppError } from "$lib/server/core/errors";
import { deepFreeze, withCache, invalidateCache } from "$lib/server/cache";
import {
  TABLES,
  envelope,
  SCHEMA_VERSION,
  AttendanceRecordSchema,
  type AttendanceRecord,
  type RowOf,
  type TableName,
} from "./schemas";
import {
  readDoc,
  readRpc,
  readTablesBatch,
  readVersion,
  writeDocIf,
  listQueueIds,
  type BatchTableEntry,
  type DocKind,
} from "./store";

/**
 * The data-layer contract (API-SPEC §1-3, storage format revised by
 * SUPABASE-MIGRATION-SPEC): every table read goes through getTable(), every
 * table write through mutate(). One JSONB envelope document per table,
 * version-CAS conditional writes. The attendance queue is split per event
 * (getQueue/mutateQueue).
 */

const TTL_TABLE_MS = 300_000;

/**
 * Local-tier TTL for tables the app never writes. `invalidateCache` reaches
 * only the instance that wrote plus Redis, so the local TTL bounds how long a
 * DIFFERENT warm instance keeps serving rows from before a write — which is
 * why cache.ts caps `table_` keys at 15s. These two have no in-app write path
 * at all (schemas/index.ts: "운영 로직은 절대 쓰지(write) 않는다"), so there is
 * no write for anyone to miss and the bound buys nothing. They are also read
 * twice each by the archive layout and once each by the root layout footer,
 * on every request, with HTTP caching disabled everywhere.
 *
 * Deliberately NOT extended to gallery-dinner, seminars, studies or
 * activities: admin edits and attendance approvals write those, and the author
 * of the change would watch it take up to two minutes to appear.
 */
const LOCAL_TTL_FROZEN_MS = 120_000;
const FROZEN_TABLES: ReadonlySet<TableName> = new Set<TableName>([
  "legacy-members",
  "legacy-private-info",
]);
const PII_TABLES: ReadonlySet<TableName> = new Set<TableName>([
  "private-info",
  "legacy-private-info",
  "applications",
]);
const TABLE_ATTEMPTS = 5;
const QUEUE_ATTEMPTS = 10; // check-in bursts contend on one document
const MAX_VERSION_CACHE_SIZE = 200;

let backoffBaseMs = 50;

const tableKey = (name: TableName) => name;
const queueKey = (eventId: string) => eventId;

// Cache keys live here and nowhere else: flows.ts invalidates through the
// helpers below instead of re-spelling the format (audit LA32-1/LA41-2). A
// queue key starts with `table_` on purpose — cache.ts caps the local tier of
// `table_` keys at 15s, and queues need that bound as much as tables do.
const tableCacheKey = (name: TableName) => `table_${name}`;
const queueCacheKey = (eventId: string) => `table_attendance-queue_${eventId}`;

/** Drops the cached read of a table written outside mutate() (a flow). */
export function invalidateTable(name: TableName): Promise<void> {
  return invalidateCache(tableCacheKey(name));
}

/** Drops the cached read of an event's queue written outside mutateQueue(). */
export function invalidateQueue(eventId: string): Promise<void> {
  versionCache.delete(versionCacheKey("queue", queueKey(eventId)));
  return invalidateCache(queueCacheKey(eventId));
}

// Conditional-GET memory: last known version + parsed rows per document.
// Its rows are deep-frozen: they are handed to every reader (through the
// cache) and to mutate()'s caller, and bounded to prevent unbounded growth
// from historical per-event attendance queues (audit LA41-1).
const versionCache = new Map<string, { version: number; rows: unknown[] }>();
const versionCacheKey = (kind: DocKind, key: string) => `${kind}:${key}`;

function setVersionCache(
  cacheKey: string,
  entry: { version: number; rows: unknown[] },
): void {
  // Refresh insertion order so active tables stay warm when evicting old queues.
  versionCache.delete(cacheKey);
  versionCache.set(cacheKey, entry);
  while (versionCache.size > MAX_VERSION_CACHE_SIZE) {
    const oldest = versionCache.keys().next().value;
    if (oldest === undefined) break;
    versionCache.delete(oldest);
  }
}

/**
 * Wraps a store call (read, write or listing) so an unreachable data layer
 * carries its own code on every path, not only on reads (audit LA41-3).
 */
async function unavailable<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error("[data] store call failed:", e);
    throw new AppError("SERVICE_UNAVAILABLE");
  }
}

function decode<S extends z.ZodTypeAny>(schema: S, doc: unknown): z.infer<S>[] {
  const parsed = envelope(schema).safeParse(doc);
  if (!parsed.success) {
    // A silent fallback here would corrupt data on the next write — fail loudly.
    throw new Error(
      `table envelope validation failed: ${parsed.error.message}`,
    );
  }
  return parsed.data.rows;
}

async function fetchRows<S extends z.ZodTypeAny>(
  kind: DocKind,
  key: string,
  schema: S,
): Promise<z.infer<S>[]> {
  const cacheKey = versionCacheKey(kind, key);
  const known = versionCache.get(cacheKey);
  // A store that cannot answer is an availability fact, not a bug: it becomes
  // SERVICE_UNAVAILABLE (503, retryable) instead of a bare 500 (W-5). Envelope
  // decoding stays outside this guard — invalid stored data IS a 500.
  if (known) {
    const version = await unavailable(() => readVersion(kind, key));
    if (version === null) {
      // Deleted (or never created) — distinct from "unchanged" (review R1-4).
      versionCache.delete(cacheKey);
      return [];
    }
    if (version === known.version) {
      setVersionCache(cacheKey, known);
      return known.rows as z.infer<S>[];
    }
  }
  const stored = await unavailable(() => readDoc(kind, key));
  if (!stored) {
    versionCache.delete(cacheKey);
    return [];
  }
  const rows = deepFreeze(decode(schema, stored.doc));
  setVersionCache(cacheKey, { version: stored.version, rows });
  return rows;
}

interface PendingTableRead {
  resolve: (rows: unknown[]) => void;
  reject: (err: unknown) => void;
}

// Microtask-coalesced batching for concurrent `getTable`/`getTableFresh` misses:
// `Promise.all([getTable("a"), getTable("b"), ...])` collapses into ONE
// `flow_read_tables` RPC round-trip, transferring `doc` only for tables whose
// stored version differs from this instance's `versionCache`.
let pendingTableBatch: Map<TableName, PendingTableRead[]> | null = null;

async function flushTableBatch(): Promise<void> {
  const batch = pendingTableBatch;
  pendingTableBatch = null;
  if (!batch || batch.size === 0) return;

  const known: Record<string, number | null> = {};
  const knownEntries = new Map<
    TableName,
    { version: number; rows: unknown[] }
  >();
  for (const name of batch.keys()) {
    const entry = versionCache.get(versionCacheKey("table", name));
    if (entry) {
      known[name] = entry.version;
      knownEntries.set(name, entry);
    } else {
      known[name] = null;
    }
  }

  let result: Record<string, BatchTableEntry>;
  try {
    result = await unavailable(() => readTablesBatch(known));
  } catch (err) {
    for (const waiters of batch.values()) {
      for (const w of waiters) w.reject(err);
    }
    return;
  }

  for (const [name, waiters] of batch.entries()) {
    const cacheKey = versionCacheKey("table", name);
    const entry = result[name];
    try {
      let rows: unknown[];
      if (!entry || !entry.exists) {
        versionCache.delete(cacheKey);
        rows = [];
      } else if (!entry.changed) {
        const cached = knownEntries.get(name);
        if (cached && cached.version === Number(entry.version)) {
          setVersionCache(cacheKey, cached);
          rows = cached.rows;
        } else {
          rows = await fetchRows("table", tableKey(name), TABLES[name]);
        }
      } else {
        rows = deepFreeze(decode(TABLES[name], entry.doc));
        setVersionCache(cacheKey, {
          version: Number(entry.version),
          rows,
        });
      }
      for (const w of waiters) w.resolve(rows);
    } catch (err) {
      for (const w of waiters) w.reject(err);
    }
  }
}

function fetchTableRows<N extends TableName>(name: N): Promise<RowOf<N>[]> {
  return new Promise<RowOf<N>[]>((resolve, reject) => {
    if (!pendingTableBatch) {
      pendingTableBatch = new Map();
      queueMicrotask(() => {
        void flushTableBatch();
      });
    }
    const waiter: PendingTableRead = {
      resolve: resolve as (rows: unknown[]) => void,
      reject,
    };
    const existing = pendingTableBatch.get(name);
    if (existing) existing.push(waiter);
    else pendingTableBatch.set(name, [waiter]);
  });
}

async function mutateObject<S extends z.ZodTypeAny>(
  kind: DocKind,
  key: string,
  schema: S,
  fn: (rows: z.infer<S>[]) => z.infer<S>[] | Promise<z.infer<S>[]>,
  maxAttempts: number,
  cacheKeyToInvalidate: string,
): Promise<z.infer<S>[]> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Always read the store directly (never the cache) so the version matches the doc.
    const stored = await unavailable(() => readDoc(kind, key));
    const rows = stored ? decode(schema, stored.doc) : ([] as z.infer<S>[]);
    const next = await fn(structuredClone(rows));
    if (JSON.stringify(next) === JSON.stringify(rows)) return deepFreeze(next); // no-op: skip the write

    // Write-side schema gate (review C1): reads validate strictly, so an
    // invalid write would BRICK the table for every future read AND repair
    // attempt. Refuse it here instead — the caller gets VALIDATION_FAILED.
    const checked = envelope(schema).safeParse(
      JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, rows: next })),
    );
    if (!checked.success) {
      console.error(
        `[data] refusing invalid write to ${kind}/${key}:`,
        checked.error.message,
      );
      throw new AppError("VALIDATION_FAILED");
    }
    // Store and cache what the gate produced, not the caller's objects: the
    // same shape every reader decodes (defaults applied, unknown keys gone),
    // so this instance cannot see a row other instances never will.
    const parsed = checked.data.rows as z.infer<S>[];

    const written = await unavailable(() =>
      writeDocIf(
        kind,
        key,
        { schemaVersion: SCHEMA_VERSION, rows: parsed },
        stored ? stored.version : null,
      ),
    );
    if (written) {
      setVersionCache(versionCacheKey(kind, key), {
        version: stored ? stored.version + 1 : 1,
        rows: deepFreeze(parsed),
      });
      await invalidateCache(cacheKeyToInvalidate);
      return parsed;
    }
    // CAS lost — back off and retry against a fresh read.
    const backoff =
      backoffBaseMs * 2 ** attempt + Math.random() * backoffBaseMs;
    await new Promise((r) => setTimeout(r, backoff));
  }
  throw new AppError("WRITE_CONFLICT");
}

// ---- tables ----------------------------------------------------------------

export async function getTable<N extends TableName>(
  name: N,
): Promise<RowOf<N>[]> {
  const localTtlMs = FROZEN_TABLES.has(name) ? LOCAL_TTL_FROZEN_MS : undefined;
  const localOnly = PII_TABLES.has(name) ? true : undefined;
  const options =
    localTtlMs !== undefined || localOnly !== undefined
      ? {
          ...(localTtlMs !== undefined ? { localTtlMs } : {}),
          ...(localOnly !== undefined ? { localOnly } : {}),
        }
      : undefined;
  return withCache(
    tableCacheKey(name),
    TTL_TABLE_MS,
    () => fetchTableRows(name),
    options,
  ) as Promise<RowOf<N>[]>;
}

/**
 * The table as the store holds it right now: bypasses both TTL cache tiers
 * (15s local / 300s Redis) and checks the live Postgres document version on
 * every call, reusing decoded rows only when the store version is identical.
 */
export async function getTableFresh<N extends TableName>(
  name: N,
): Promise<RowOf<N>[]> {
  return fetchTableRows(name);
}

export async function mutate<N extends TableName>(
  name: N,
  fn: (rows: RowOf<N>[]) => RowOf<N>[] | Promise<RowOf<N>[]>,
): Promise<RowOf<N>[]> {
  return mutateObject(
    "table",
    tableKey(name),
    TABLES[name],
    fn as (rows: unknown[]) => unknown[],
    TABLE_ATTEMPTS,
    tableCacheKey(name),
  ) as Promise<RowOf<N>[]>;
}

// ---- attendance queue (per-event documents) ---------------------------------

export async function getQueue(eventId: string): Promise<AttendanceRecord[]> {
  return withCache(queueCacheKey(eventId), TTL_TABLE_MS, () =>
    fetchRows("queue", queueKey(eventId), AttendanceRecordSchema),
  );
}

export async function mutateQueue(
  eventId: string,
  fn: (
    rows: AttendanceRecord[],
  ) => AttendanceRecord[] | Promise<AttendanceRecord[]>,
): Promise<AttendanceRecord[]> {
  return mutateObject(
    "queue",
    queueKey(eventId),
    AttendanceRecordSchema,
    fn,
    QUEUE_ATTEMPTS,
    queueCacheKey(eventId),
  );
}

export async function listQueues(): Promise<
  { eventId: string; rows: AttendanceRecord[] }[]
> {
  const eventIds = await unavailable(() => listQueueIds());
  return Promise.all(
    eventIds.map(async (eventId) => ({
      eventId,
      rows: await getQueue(eventId),
    })),
  );
}

export async function listPendingQueues(): Promise<
  { eventId: string; rows: AttendanceRecord[] }[]
> {
  // Single partial-index query on rel_attendance_records (WHERE status='pending'),
  // eliminating the 1 + N per-event queue reads on the admin dashboard.
  const res = await unavailable(() =>
    readRpc<{ queues?: { eventId: string; rows: unknown[] }[] }>(
      "flow_list_pending_attendance",
      {},
    ),
  );
  return (res?.queues ?? []).map(({ eventId, rows }) => {
    const parsed = AttendanceRecordSchema.array().safeParse(rows);
    if (!parsed.success) {
      throw new Error(
        `pending attendance validation failed (${eventId}): ${parsed.error.message}`,
      );
    }
    return { eventId, rows: deepFreeze(parsed.data) };
  });
}

// ---- test hooks (no production callers) ------------------------------------

export function _resetDataLayerForTests(opts?: {
  backoffBaseMs?: number;
}): void {
  versionCache.clear();
  backoffBaseMs = opts?.backoffBaseMs ?? 50;
}
