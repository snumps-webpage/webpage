import { env } from "$env/dynamic/private";
import { KST_OFFSET_MS } from "$lib/server/core/time";
import { readVersion } from "$lib/server/data/store";
import {
  listBackups,
  listStaged,
  removeBackups,
  removeStaged,
  uploadToBackups,
} from "$lib/server/data/storage";
import { callFlow, type FlowResult } from "$lib/server/data/flows";
import {
  markFailed,
  newCronReport,
  runIsolated,
  type CronReport,
} from "./cron-status";
import { promoteQualifiedMembers } from "./member-standing";
import { getTable, mutate } from "$lib/server/data/tables";

/**
 * Maintenance job (SUPABASE-MIGRATION-SPEC §5 잡3, R2-9): staging cleanup,
 * keep-alive SELECT, and the weekly backup branch (§7 B1/B2 + B1 retention).
 * Its own endpoint (/api/cron/maintenance) — deliberately NOT a sync-events
 * CronStep, so the hourly job stays cheap and the daily job owns the DB-touch
 * cadence.
 */

export const STAGING_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BACKUP_RETENTION_MS = 8 * 7 * 24 * 60 * 60 * 1000; // B1: 8-week rotation

const STAGING_PREFIX = "pending";
const DUMPS_PREFIX = "dumps";

/**
 * One REAL DB read — resets Supabase's 7-day inactivity pause timer, which
 * counts DB query activity only (spec §0/§5, R1-12). Deliberately calls
 * readVersion on the store seam instead of getTable(): getTable is wrapped in
 * withCache + the conditional-GET version cache, so it could answer without
 * ever touching Postgres — which would NOT count as activity.
 */
export async function keepAliveSelect(): Promise<boolean> {
  await readVersion("table", "members");
  return true;
}

/** Storage listings name entries relative to the listed prefix. */
function fullPath(prefix: string, name: string): string {
  return `${prefix}/${name}`;
}

/**
 * Every staged file under `prefix`, however deep. Listings are one level deep
 * (Supabase `.list`) and uploads sit at pending/<purpose>/<file>, so the walk
 * descends into folder rows — the ones that carry no timestamp.
 */
async function listStagedFiles(
  prefix: string,
): Promise<{ path: string; createdAt: string }[]> {
  const entries = await listStaged(prefix);
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = fullPath(prefix, entry.name);
      if (entry.createdAt === "") return listStagedFiles(path);
      return [{ path, createdAt: entry.createdAt }];
    }),
  );
  return nested.flat();
}

/** Reap staged uploads older than STAGING_TTL_MS. Returns the removed count. */
export async function cleanupStaging(now: Date = new Date()): Promise<number> {
  const cutoff = now.getTime() - STAGING_TTL_MS;
  const files = await listStagedFiles(STAGING_PREFIX);
  const paths = files
    .filter((f) => {
      const created = Date.parse(f.createdAt);
      return Number.isFinite(created) && created < cutoff;
    })
    .map((f) => f.path);
  await removeStaged(paths);
  return paths.length;
}

/**
 * Reap unsent `.eml` broadcast draft rows saved more than STAGING_TTL_MS ago.
 * The draft files live under pending/ and are reaped by cleanupStaging; this
 * only drops the rows. Nothing is written when no row is stale. Returns the
 * removed count.
 */
export async function removeStaleDrafts(
  now: Date = new Date(),
): Promise<number> {
  const cutoff = now.getTime() - STAGING_TTL_MS;
  const isStale = (savedAt: string) => {
    const saved = Date.parse(savedAt);
    return Number.isFinite(saved) && saved < cutoff;
  };
  if (
    !(await getTable("mail-broadcast-drafts")).some((r) => isStale(r.savedAt))
  )
    return 0;

  let removed = 0;
  await mutate("mail-broadcast-drafts", (rows) => {
    // CAS 충돌로 다시 불릴 수 있다 — 매번 새로 센다
    const kept = rows.filter((r) => !isStale(r.savedAt));
    removed = rows.length - kept.length;
    return kept;
  });
  return removed;
}

// B2 missing-env skip is logged once per process, not once per Sunday run.
let warnedMissingBackupEnv = false;

/** B2 (spec §7): push the dump to a private GitHub repo via the contents API. */
const EXTERNAL_HTTP_TIMEOUT_MS = 15_000;

async function existingGitHubSha(
  repo: string,
  path: string,
  headers: Record<string, string>,
): Promise<string | undefined> {
  const res = await fetch(
    `https://api.github.com/repos/${repo}/contents/${path}`,
    { headers, signal: AbortSignal.timeout(EXTERNAL_HTTP_TIMEOUT_MS) },
  );
  if (res.ok) return ((await res.json()) as { sha?: string }).sha;
  // Contents API returns 403 (too_large) for files > 1 MB; fall back to listing
  // the parent directory, which returns sha without the blob body.
  if (res.status === 403) {
    const slash = path.lastIndexOf("/");
    const dir = slash > 0 ? path.slice(0, slash) : "";
    const name = slash > 0 ? path.slice(slash + 1) : path;
    const dirRes = await fetch(
      `https://api.github.com/repos/${repo}/contents/${dir}`,
      { headers, signal: AbortSignal.timeout(EXTERNAL_HTTP_TIMEOUT_MS) },
    );
    if (dirRes.ok) {
      const entries = (await dirRes.json()) as Array<{
        name?: string;
        sha?: string;
      }>;
      if (Array.isArray(entries)) {
        return entries.find((e) => e.name === name)?.sha;
      }
    }
  }
  return undefined;
}

type PushOutcome = "pushed" | "skipped" | "failed";

async function pushDumpToGitHub(
  path: string,
  body: string,
): Promise<PushOutcome> {
  const repo = env.GITHUB_BACKUP_REPO;
  const token = env.GITHUB_BACKUP_TOKEN;
  if (!repo || !token) {
    if (!warnedMissingBackupEnv) {
      warnedMissingBackupEnv = true;
      console.warn(
        "[maintenance] GITHUB_BACKUP_REPO/TOKEN not set — skipping B2 push",
      );
    }
    // Not configured is not a failure — but it must not read as success either.
    return "skipped";
  }
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
  };
  try {
    // The contents API requires the current sha to overwrite; 404 means new file.
    const url = `https://api.github.com/repos/${repo}/contents/${path}`;
    const sha = await existingGitHubSha(repo, path, headers);
    const res = await fetch(url, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(EXTERNAL_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        message: `backup: ${path}`,
        content: Buffer.from(body, "utf-8").toString("base64"),
        ...(sha ? { sha } : {}),
      }),
    });
    if (!res.ok) {
      console.error(`[maintenance] B2 GitHub push failed: HTTP ${res.status}`);
      return "failed";
    }
    return "pushed";
  } catch (e) {
    console.error("[maintenance] B2 GitHub push failed:", e);
    return "failed";
  }
}

/** B1 retention: drop dump objects older than 8 weeks. Never fails the backup. */
async function pruneOldDumps(
  now: Date,
  existingEntries?: { name: string; createdAt: string }[],
): Promise<void> {
  try {
    const cutoff = now.getTime() - BACKUP_RETENTION_MS;
    const entries = existingEntries ?? (await listBackups(DUMPS_PREFIX));
    const old = entries
      .filter((e) => {
        if (e.createdAt === "") return false;
        const created = Date.parse(e.createdAt);
        return Number.isFinite(created) && created < cutoff;
      })
      .map((e) => fullPath(DUMPS_PREFIX, e.name));
    await removeBackups(old);
  } catch (e) {
    console.error("[maintenance] B1 retention prune failed:", e);
  }
  // TODO(§7 B3, 잡3): assets-mirror/ 90-day cleanup — needs original-deletion
  // tracking, whose data linkage lands with the MIG track. Not implemented here.
}

/**
 * Weekly backup (spec §7 B1+B2): one JSON dump into the backups bucket, then
 * the same JSON pushed off-platform to GitHub.
 *
 * The dump is everything a restore needs — every table document, every
 * attendance queue and the audit log — read by one SQL statement
 * (flow_backup_snapshot), so it is one snapshot. It used to read app_tables
 * only, one document at a time: queues and the audit log were never backed
 * up, and an approval committing mid-dump could leave the person in neither
 * table (audit LB24-1, LB24-4). The shape matches scripts/ops/ops-backup-db.mjs.
 */
export async function runWeeklyBackup(
  now: Date = new Date(),
  existingDumps?: { name: string; createdAt: string }[],
): Promise<{
  dumped: number;
  queues: number;
  auditRows: number;
  pushed: boolean;
  /** The push was configured and did not land — `pushed: false` alone is also "not configured". */
  pushFailed: boolean;
}> {
  const tables = await callFlow<
    FlowResult & {
      app_tables: unknown[];
      app_queues: unknown[];
      audit_log: unknown[];
    }
  >("flow_backup_snapshot", {});
  const body = JSON.stringify({ takenAt: now.toISOString(), tables });
  const kstDate = new Date(now.getTime() + KST_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
  const path = `${DUMPS_PREFIX}/${kstDate}.json`;

  await uploadToBackups(path, body); // B1
  const push = await pushDumpToGitHub(path, body); // B2 — never throws
  await pruneOldDumps(now, existingDumps); // 8-week rotation — never throws

  // The off-platform copy is the only recovery path once a paused project
  // expires (spec §7), so a failed push has to reach the run's failures — it
  // used to return `pushed: false`, which is also the not-configured value.
  return {
    dumped: tables.app_tables.length,
    queues: tables.app_queues.length,
    auditRows: tables.audit_log.length,
    pushed: push === "pushed",
    pushFailed: push === "failed",
  };
}

/**
 * Dead-man's switch ping (spec §5-3): call ONLY on SUCCESS paths, so
 * Healthchecks' grace window catches every silence mode — scheduler death,
 * deploy accidents, and project pause alike. Failures are ignored: the ping
 * must never fail the cron that just succeeded.
 */
export async function pingHeartbeat(): Promise<void> {
  const url = env.HEALTHCHECKS_PING_URL;
  if (!url) return;
  try {
    await fetch(url, { signal: AbortSignal.timeout(5_000) });
  } catch {
    // ignored — see above
  }
}

function isSundayKst(now: Date): boolean {
  return new Date(now.getTime() + KST_OFFSET_MS).getUTCDay() === 0;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Sunday (KST) is the schedule; any later day catches up when the newest
 * dump is a week old or there is none. Sunday alone left a failed or missed
 * run unretried for another week — 14 days against an RPO of 7 (spec §7 B1,
 * audit LB24-2). A listing that fails counts as due: trying costs one dump.
 */
async function backupDue(now: Date): Promise<{
  due: boolean;
  entries?: { name: string; createdAt: string }[];
}> {
  if (isSundayKst(now)) return { due: true };
  try {
    const entries = await listBackups(DUMPS_PREFIX);
    const newest = Math.max(
      ...entries.map((e) => Date.parse(e.createdAt)).filter(Number.isFinite),
    ); // -Infinity when there is no dump
    return { due: now.getTime() - newest >= WEEK_MS, entries };
  } catch (e) {
    console.error("[maintenance] dump listing failed — backing up:", e);
    return { due: true };
  }
}

/**
 * The daily maintenance run (잡3). Each phase is isolated like runCron — one
 * failing phase reports itself in `failures` without starving the others.
 * Failures: keepalive_failed, cleanup_failed, promote_failed, backup_failed,
 * backup_push_failed.
 */
export async function runMaintenance(
  now: Date = new Date(),
): Promise<CronReport> {
  const report = newCronReport();
  const log = "[maintenance]";

  const keptAlive = await runIsolated(
    report,
    "keepalive",
    async () => ({ keptAlive: await keepAliveSelect() }),
    log,
  );
  // The response body has always carried keptAlive; false says why it is red.
  if (!keptAlive) report.counts.keptAlive = false;

  await runIsolated(
    report,
    "cleanup",
    async () => ({
      stagedRemoved: await cleanupStaging(now),
      draftsRemoved: await removeStaleDrafts(now),
    }),
    log,
  );

  // 회칙 제4조 ④: 요건을 채운 준회원은 매일 정회원으로 (snumps-webpage/D-000073)
  await runIsolated(
    report,
    "promote",
    async () => ({ promoted: await promoteQualifiedMembers(now) }),
    log,
  );

  const backupCheck = await backupDue(now);
  if (backupCheck.due) {
    await runIsolated(
      report,
      "backup",
      async () => {
        const { pushFailed, ...counts } = await runWeeklyBackup(
          now,
          backupCheck.entries,
        );
        if (pushFailed) markFailed(report, "backup_push");
        return counts;
      },
      log,
    );
  }

  return report;
}
