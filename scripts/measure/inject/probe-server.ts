// 실측 하네스 전용 — scripts/measure/start.sh가 **격리 복사본에만** 이 파일을
// src/routes/api/__probe/+server.ts로 끼워 넣는다. 레포의 src/에는 두지 않는다:
// 운영 빌드에 존재하지 않는 것이 첫 번째 방어선이다.
//
// 그래도 복사본이 잘못 쓰일 때를 위해 가드를 한 겹 더 둔다 — dev 서버,
// 메모리 백엔드, 토큰 세 조건이 모두 맞을 때만 응답하고 아니면 404.
import { json, error, type RequestHandler } from "@sveltejs/kit";
import { dev } from "$app/environment";
import { env } from "$env/dynamic/private";
import * as mem from "$lib/server/data/store-memory";
import * as stg from "$lib/server/data/storage-memory";
import { invalidateCache } from "$lib/server/cache";
import { _resetDataLayerForTests } from "$lib/server/data/tables";
import { TABLE_NAMES } from "$lib/server/data/schemas";

// Seed migrations (`*_seed.sql`, e.g. the charter import) put rows a fresh
// database starts with. Each is a guarded DO block that writes only into
// empty tables, so re-running it after `reset` is safe.
const SEED_MIGRATIONS = import.meta.glob("/supabase/migrations/*_seed.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function guard(request: Request) {
  if (!dev || env.DATA_BACKEND !== "memory" || !env.PROBE_TOKEN)
    throw error(404);
  if (request.headers.get("x-probe") !== env.PROBE_TOKEN) throw error(404);
}

/** reset: 저장소와 캐시를 비운다. put/seed: 문서를 그대로 넣는다. */
export const POST: RequestHandler = async ({ request }) => {
  guard(request);
  const body = (await request.json()) as {
    op: "seed" | "put" | "reset" | "stage";
    tables?: { name: string; doc: unknown }[];
    queues?: { event_id: string; doc: unknown }[];
    /** stage: 브라우저가 서명 업로드 주소로 PUT한 것을 흉내 냄 */
    path?: string;
    base64?: string;
    contentType?: string;
  };
  if (body.op === "stage") {
    if (!body.path || body.base64 === undefined) throw error(400);
    stg.__stageBytes(
      body.path,
      new Uint8Array(Buffer.from(body.base64, "base64")),
      body.contentType,
    );
    return json({ ok: true });
  }
  if (body.op === "reset") {
    // 테이블 캐시는 저장소보다 오래 산다 — 전부 지우지 않으면 다음 실행이
    // 로컬 TTL 동안 이전 실행의 행을 읽는다.
    const queueIds = [...(await mem.__docs("queue")).keys()];
    await mem.__reset();
    for (const id of queueIds)
      await invalidateCache(`table_attendance-queue_${id}`);
    // Back to a fresh database, not an empty one: the server starts with the
    // seed migrations applied (e.g. /about/charter needs the charter rows).
    for (const file of Object.keys(SEED_MIGRATIONS).sort())
      await mem.__sql(SEED_MIGRATIONS[file]);
    for (const name of TABLE_NAMES) await invalidateCache(`table_${name}`);
  }
  for (const t of body.tables ?? []) {
    await mem.__putRawDoc("table", t.name, t.doc);
    await invalidateCache(`table_${t.name}`);
  }
  for (const q of body.queues ?? []) {
    await mem.__putRawDoc("queue", q.event_id, q.doc);
    await invalidateCache(`table_attendance-queue_${q.event_id}`);
  }
  _resetDataLayerForTests({ backoffBaseMs: 50 });
  return json({ ok: true });
};

/**
 * 저장된 **원본** 문서 — zod 기본값이 씌워지기 전이다(예: 옛 행에는
 * `posterKey`·`schedule`이 없을 수 있다). 판정할 때 앱 규칙을 맞출 것.
 */
export const GET: RequestHandler = async ({ request, url }) => {
  guard(request);
  const key = url.searchParams.get("key");
  // staged: staging 객체 원본 바이트(서명 주소로 받는 것을 흉내 냄)
  if (url.searchParams.get("kind") === "staged") {
    const bytes = key ? await stg.readStaged(key) : null;
    if (!bytes) throw error(404);
    return new Response(bytes, {
      headers: { "content-type": "application/octet-stream" },
    });
  }
  const kind = (url.searchParams.get("kind") ?? "table") as "table" | "queue";
  const docs = await mem.__docs(kind);
  if (key) return json(docs.get(key)?.doc ?? null);
  return json([...docs.keys()]);
};
