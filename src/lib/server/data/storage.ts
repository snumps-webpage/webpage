import { env } from "$env/dynamic/private";
import { getSupabase, isMemoryBackend } from "./supabase";

/**
 * The in-process backend, loaded only in development builds: `import.meta.env.DEV`
 * is a build-time constant, so a production build drops this import — and with
 * it PGlite and the migration SQL (≈17 MB in the function, audit LA40-1).
 */
const memory = (): Promise<typeof import("./storage-memory")> =>
  import.meta.env.DEV
    ? import("./storage-memory")
    : Promise.reject(
        new Error("the memory backend is not in production builds"),
      );

/**
 * The asset-storage seam (SUPABASE-MIGRATION-SPEC §4): Supabase Storage with
 * three buckets — private `staging` for pending uploads, public `assets` for
 * promoted files, private `backups` for the B3 asset mirror (§7). The ONLY
 * module that touches supabase.storage for uploads; everything above goes
 * through services/uploads.ts.
 *
 * DATA_BACKEND=memory delegates every call to ./storage-memory — a runtime dev
 * backend, and the same module vitest swaps in via vi.mock (same pattern as
 * store.ts).
 */

export interface StagedObjectInfo {
  size: number;
  contentType: string;
}

function stagingBucket(): string {
  return env.SUPABASE_STAGING_BUCKET || "staging";
}

function assetsBucket(): string {
  return env.SUPABASE_ASSETS_BUCKET || "assets";
}

function backupsBucket(): string {
  return env.SUPABASE_BACKUPS_BUCKET || "backups";
}

type StorageErrorLike = {
  message: string;
  status?: number;
  statusCode?: string;
  code?: string;
};

/**
 * The OBJECT is missing — not the bucket. Supabase answers a missing bucket
 * with 404 "Bucket not found" too; reading that as "no such file" turned a
 * mistyped bucket env var into silent 404s for every asset (audit LA38-1).
 */
function isNotFound(error: StorageErrorLike): boolean {
  if (/bucket/i.test(error.message)) return false;
  return (
    error.status === 404 ||
    error.statusCode === "404" ||
    error.code === "NoSuchKey" ||
    error.code === "not_found" ||
    /not.?found/i.test(error.message)
  );
}

/**
 * Signed upload URL into the STAGING bucket.
 *
 * NOTE (spec §4-2): Supabase signed-upload expiry is FIXED at ~2 hours and
 * not configurable — `expiresInSeconds` is accepted for signature parity with
 * the old presigner and IGNORED. Content-Type is NOT signed either; the
 * promotion step is the enforcement point.
 */
export async function createUploadUrl(
  path: string,
  expiresInSeconds?: number,
): Promise<string> {
  if (isMemoryBackend())
    return (await memory()).createUploadUrl(path, expiresInSeconds);
  void expiresInSeconds; // fixed ~2h expiry — see note above
  const { data, error } = await getSupabase()
    .storage.from(stagingBucket())
    .createSignedUploadUrl(path);
  if (error)
    throw new Error(`createUploadUrl(${path}) failed: ${error.message}`);
  return data.signedUrl;
}

/** HeadObject replacement: staging `.info(path)` — null when the object is missing. */
export async function stagedInfo(
  path: string,
): Promise<StagedObjectInfo | null> {
  if (isMemoryBackend()) return (await memory()).stagedInfo(path);
  const { data, error } = await getSupabase()
    .storage.from(stagingBucket())
    .info(path);
  if (error) {
    if (isNotFound(error)) return null; // never uploaded or already reaped
    throw new Error(`stagedInfo(${path}) failed: ${error.message}`);
  }
  // The size cap is enforced only here (a signed upload URL cannot limit
  // size); an unknown size used to read as 0, under every cap (audit LA38-2).
  if (typeof data.size !== "number") {
    throw new Error(`stagedInfo(${path}) failed: no size in the response`);
  }
  return {
    size: data.size,
    contentType: data.contentType ?? "application/octet-stream",
  };
}

/**
 * 스테이징 객체의 앞부분 바이트 — 매직 바이트(파일 시그니처) 검증용.
 * Content-Type은 브라우저가 서명 없이 보내므로 신뢰 불가 → 실제 바이트로 확인.
 * Supabase JS는 range download가 없어 전체를 받아 앞부분만 복사한다(slice로 큰 버퍼 GC 허용).
 */
export async function readStagedHead(
  path: string,
  maxBytes: number,
): Promise<Uint8Array | null> {
  if (isMemoryBackend()) return (await memory()).readStagedHead(path, maxBytes);
  const { data, error } = await getSupabase()
    .storage.from(stagingBucket())
    .download(path);
  if (error) {
    if (isNotFound(error)) return null;
    throw new Error(`readStagedHead(${path}) failed: ${error.message}`);
  }
  const buf = new Uint8Array(await data.arrayBuffer());
  return buf.slice(0, maxBytes);
}

/**
 * 스테이징 객체 전체 바이트 — `.eml` 발송이 서버에서 다시 읽어 해석함(D-000128).
 * 없으면 null.
 */
export async function readStaged(path: string): Promise<Uint8Array | null> {
  if (isMemoryBackend()) return (await memory()).readStaged(path);
  const { data, error } = await getSupabase()
    .storage.from(stagingBucket())
    .download(path);
  if (error) {
    if (isNotFound(error)) return null;
    throw new Error(`readStaged(${path}) failed: ${error.message}`);
  }
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Cross-bucket move staging → assets. Supabase does not claim atomicity here
 * (spec §4-2); leftovers from a failed move are the cleanup job's problem.
 */
export async function promoteToAssets(
  stagingPath: string,
  assetPath: string,
): Promise<void> {
  if (isMemoryBackend())
    return (await memory()).promoteToAssets(stagingPath, assetPath);
  const { error } = await getSupabase()
    .storage.from(stagingBucket())
    .move(stagingPath, assetPath, { destinationBucket: assetsBucket() });
  if (error) {
    throw new Error(
      `promoteToAssets(${stagingPath} → ${assetPath}) failed: ${error.message}`,
    );
  }
}

/** Copy while retaining the retry source until its database reference commits. */
export async function copyStagedToAssets(
  stagingPath: string,
  assetPath: string,
): Promise<void> {
  if (isMemoryBackend())
    return (await memory()).copyStagedToAssets(stagingPath, assetPath);
  const { error } = await getSupabase()
    .storage.from(stagingBucket())
    .copy(stagingPath, assetPath, { destinationBucket: assetsBucket() });
  if (error) throw new Error(`copyStagedToAssets failed: ${error.message}`);
}

/** B3 asset mirror (spec §7): copy a promoted asset into the private backups bucket. */
export async function copyToBackups(
  sourceBucket: "assets",
  sourcePath: string,
  backupPath: string,
): Promise<void> {
  if (isMemoryBackend())
    return (await memory()).copyToBackups(sourceBucket, sourcePath, backupPath);
  const { error } = await getSupabase()
    .storage.from(assetsBucket())
    .copy(sourcePath, backupPath, { destinationBucket: backupsBucket() });
  if (error) {
    throw new Error(
      `copyToBackups(${sourcePath} → ${backupPath}) failed: ${error.message}`,
    );
  }
}

/**
 * Signed read URL into the ASSETS bucket.
 *
 * This is what replaces "public bucket + guessable URL": the bucket itself is
 * private, and every read goes through the app, which decides who may have a
 * URL and for how long (services/asset-access.ts). Returns null when the
 * object is gone, so a deleted file reads as 404 rather than a broken link.
 */
export async function createSignedAssetUrl(
  path: string,
  expiresInSeconds: number,
): Promise<string | null> {
  if (isMemoryBackend())
    return (await memory()).createSignedAssetUrl(path, expiresInSeconds);
  const { data, error } = await getSupabase()
    .storage.from(assetsBucket())
    .createSignedUrl(path, expiresInSeconds);
  if (error) {
    if (isNotFound(error as StorageErrorLike)) return null;
    throw new Error(`createSignedAssetUrl(${path}) failed: ${error.message}`);
  }
  return data?.signedUrl ?? null;
}

/**
 * Admin deletion from the ASSETS bucket — the operation this seam never had
 * (it could only delete staging and backups), which is why a removed record
 * kept serving its files forever.
 *
 * The B3 mirror under `assets-mirror/` in the private backups bucket is
 * deliberately NOT touched: that copy is the recovery path for a mistaken
 * delete, and it is not reachable from the web.
 */
export async function removeAssets(paths: string[]): Promise<void> {
  if (isMemoryBackend()) return (await memory()).removeAssets(paths);
  if (paths.length === 0) return;
  const { error } = await getSupabase()
    .storage.from(assetsBucket())
    .remove(paths);
  if (error)
    throw new Error(
      `removeAssets(${paths.length} paths) failed: ${error.message}`,
    );
}

/**
 * STAGING 버킷에 바이트를 올림(덮어쓰기 허용). 외부 메일 미리보기 이미지처럼
 * 서버가 만든 임시 객체용 — D-000162.
 */
export async function uploadStaged(
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  if (isMemoryBackend())
    return (await memory()).uploadStaged(path, bytes, contentType);
  const { error } = await getSupabase()
    .storage.from(stagingBucket())
    .upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`uploadStaged failed: ${error.message}`);
}

/** STAGING 버킷 객체의 서명 읽기 주소. 실패는 throw(호출자가 잡음). */
export async function createSignedStagedUrl(
  path: string,
  expiresInSeconds: number,
): Promise<string> {
  if (isMemoryBackend())
    return (await memory()).createSignedStagedUrl(path, expiresInSeconds);
  const { data, error } = await getSupabase()
    .storage.from(stagingBucket())
    .createSignedUrl(path, expiresInSeconds);
  if (error) throw new Error(`createSignedStagedUrl failed: ${error.message}`);
  if (!data?.signedUrl)
    throw new Error("createSignedStagedUrl failed: no url in the response");
  return data.signedUrl;
}

export async function removeStaged(paths: string[]): Promise<void> {
  if (isMemoryBackend()) return (await memory()).removeStaged(paths);
  if (paths.length === 0) return;
  const { error } = await getSupabase()
    .storage.from(stagingBucket())
    .remove(paths);
  if (error)
    throw new Error(
      `removeStaged(${paths.length} paths) failed: ${error.message}`,
    );
}

const LIST_PAGE_SIZE = 1000;

/**
 * One level of `.list(prefix)`, every page of it. A single call returns at
 * most `limit` rows, so without paging a large folder is silently truncated.
 * Folder rows carry `created_at: null` — surfaced as "" (callers descend into
 * them; the listing itself is not recursive).
 */
async function listAll(
  bucket: string,
  prefix: string,
  label: string,
): Promise<{ name: string; createdAt: string }[]> {
  const out: { name: string; createdAt: string }[] = [];
  for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
    const { data, error } = await getSupabase()
      .storage.from(bucket)
      .list(prefix, { limit: LIST_PAGE_SIZE, offset });
    if (error) throw new Error(`${label}(${prefix}) failed: ${error.message}`);
    const page = data ?? [];
    for (const f of page)
      out.push({ name: f.name, createdAt: f.created_at ?? "" });
    if (page.length < LIST_PAGE_SIZE) return out;
  }
}

export async function listStaged(
  prefix: string,
): Promise<{ name: string; createdAt: string }[]> {
  if (isMemoryBackend()) return (await memory()).listStaged(prefix);
  return listAll(stagingBucket(), prefix, "listStaged");
}

// ---- backups bucket (B1 weekly dumps, spec §7 — used by services/maintenance) --

/** B1 dump writer: upload a JSON body into the private backups bucket. */
export async function uploadToBackups(
  path: string,
  body: string,
): Promise<void> {
  if (isMemoryBackend()) return (await memory()).uploadToBackups(path, body);
  const { error } = await getSupabase()
    .storage.from(backupsBucket())
    .upload(path, body, { contentType: "application/json", upsert: true });
  if (error)
    throw new Error(`uploadToBackups(${path}) failed: ${error.message}`);
}

/** List the backups bucket under a prefix — same shape/caveats as listStaged. */
export async function listBackups(
  prefix: string,
): Promise<{ name: string; createdAt: string }[]> {
  if (isMemoryBackend()) return (await memory()).listBackups(prefix);
  return listAll(backupsBucket(), prefix, "listBackups");
}

/** B1 8-week rotation: remove old dump objects from the backups bucket. */
export async function removeBackups(paths: string[]): Promise<void> {
  if (isMemoryBackend()) return (await memory()).removeBackups(paths);
  if (paths.length === 0) return;
  const { error } = await getSupabase()
    .storage.from(backupsBucket())
    .remove(paths);
  if (error)
    throw new Error(
      `removeBackups(${paths.length} paths) failed: ${error.message}`,
    );
}
