import { env } from "$env/dynamic/private";
import { building } from "$app/environment";
import { sequence } from "@sveltejs/kit/hooks";
import {
  json,
  type Handle,
  type HandleServerError,
  type RequestEvent,
} from "@sveltejs/kit";
import { handle as authHandle } from "./auth";
import {
  assertPreviewBypassAllowed,
  buildDevPreviewSession,
  devPreviewPlaceholder,
  previewLoginResponse,
  resolveDevPreviewRole,
} from "$lib/server/dev-preview";
import { decide, needsMemberResolution, zoneOf } from "$lib/server/guards/zone";
import {
  hasApplication,
  resolveMember,
} from "$lib/server/guards/resolve-member";
import { AppError } from "$lib/server/core/errors";
import { signedIn } from "$lib/server/auth-guards";

if (!building && !env.AUTH_SECRET) {
  console.error("FATAL: AUTH_SECRET is not set. Authentication will fail.");
}

/**
 * 캐시 실드 (2026-09-01 실사고 — 최외곽 핸들).
 * prod 엣지가 쿠키·쿼리·cache-control과 무관하게 경로 단위로 SSR 응답을
 * 재생하는 것이 실측됐다(무작위 쿼리에도 HIT, no-store 응답도 HIT) — 그 결과
 * A에게 렌더된 개인화 페이지가 B에게 서빙되는 교차 유출이 발생했다.
 * 모든 SSR 응답에 브라우저·CDN 캐시를 전면 금지한다. Vercel CDN은
 * Vercel-CDN-Cache-Control을 최우선으로 존중한다. 정적 자산(/_app 등)은
 * 훅을 거치지 않으므로 영향 없다. 공개 페이지 캐시 재도입은 유출 원인의
 * 플랫폼 측 규명 이후에만 검토한다.
 */
const NO_STORE = {
  "cache-control": "private, no-store",
  "vercel-cdn-cache-control": "no-store",
  "cdn-cache-control": "no-store",
} as const;

const cacheShield: Handle = async ({ event, resolve }) => {
  try {
    const response = await resolve(event);
    for (const [k, v] of Object.entries(NO_STORE)) response.headers.set(k, v);
    return response;
  } catch (e) {
    if (e instanceof AppError && e.code === "SERVICE_UNAVAILABLE") {
      console.error(`[503] ${event.request.method} ${event.url.pathname}`, e);
      return guardRefusal(event, 503, "일시적인 서버 오류가 발생했습니다.");
    }
    console.error(`[500] ${event.request.method} ${event.url.pathname}`, e);
    return guardRefusal(event, 500, "Internal Error");
  }
};

/** A `use:enhance` form submission — it expects a Kit ActionResult as JSON. */
function isEnhancedAction(event: RequestEvent): boolean {
  return (
    event.request.method === "POST" &&
    event.request.headers.get("x-sveltekit-action") === "true"
  );
}

/**
 * The guard's redirect. An enhanced form gets it as Kit's own action handler
 * would send it (`{type:"redirect"}`, 200) — a bare 303 was followed to an
 * HTML page the client could not parse, and the user saw the 500 error page
 * (audit LD01-1). Returned, not thrown, so cacheShield still applies.
 */
function guardRedirect(event: RequestEvent, location: string) {
  if (isEnhancedAction(event)) {
    return json(
      { type: "redirect", status: 303, location },
      { headers: NO_STORE },
    );
  }
  return new Response(null, {
    status: 303,
    headers: { location, ...NO_STORE },
  });
}

/**
 * A guard refusal, returned rather than thrown (W-23): a throw leaves through
 * Kit's fatal-error path and skips cacheShield, so 404/403/500 went out
 * without no-store. Shaped like that path — JSON for data/JSON requests, the
 * plain error page otherwise (a throw from `handle` never rendered
 * +error.svelte either).
 */
function guardRefusal(event: RequestEvent, status: number, message: string) {
  // An enhanced form parses a Kit ActionResult; `{message}` without a `type`
  // made the submission do nothing at all (audit LD01-1).
  if (isEnhancedAction(event)) {
    return json(
      { type: "error", error: { message } },
      { status, headers: NO_STORE },
    );
  }
  const accept = event.request.headers.get("accept") ?? "";
  if (event.isDataRequest || accept.includes("application/json")) {
    return json({ message }, { status, headers: NO_STORE });
  }
  const safe = message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${status}</title></head>` +
      `<body><h1>${status}</h1><p>${safe}</p><p><a href="/">처음으로</a></p></body></html>`,
    {
      status,
      headers: { ...NO_STORE, "content-type": "text/html; charset=utf-8" },
    },
  );
}

/**
 * First in the chain, so a production deploy with the preview login flag set
 * refuses every request — /auth/* included — before anything else runs
 * (snumps-webpage/D-000177).
 */
const previewBypassGuard: Handle = async ({ event, resolve }) => {
  assertPreviewBypassAllowed();
  return resolve(event);
};

export const devPreviewHandle: Handle = async ({ event, resolve }) => {
  // Preview login: key check + signed cookie + redirect without the key
  // (D-000177·182). Local dev keeps the old query-and-cookie path below.
  const login = previewLoginResponse(event.url, event.cookies, NO_STORE);
  if (login) return login;

  const devPreviewRole = resolveDevPreviewRole(event.url, event.cookies);

  if (devPreviewRole) {
    const session = buildDevPreviewSession(devPreviewRole);
    event.locals.auth = async () => session;
    // Each preview role is a real account in the preview's (dev) database,
    // looked up like any login: the database decides admin and registration,
    // and the authority checks inside the flows find its private-info row.
    // Without that account (local memory backend, fresh dev DB) the role is
    // shown with a placeholder member that can browse but every write is
    // refused — no flow knows it.
    event.locals.member =
      (await resolveMember(session.user.email)) ??
      devPreviewPlaceholder(devPreviewRole);
  }

  return resolve(event);
};

const memoizeAuthHandle: Handle = async ({ event, resolve }) => {
  const rawAuth = event.locals.auth;
  if (typeof rawAuth === "function") {
    let cached: ReturnType<typeof rawAuth> | undefined;
    event.locals.auth = () => {
      cached ??= rawAuth();
      return cached;
    };
  }
  return resolve(event);
};

/**
 * Zone guard (IMPLEMENTATION-SPEC BE-20): the route group IS the access zone.
 * Pure decisions live in guards/zone.ts; this handle only gathers context.
 */
export const zoneGuard: Handle = async ({ event, resolve }) => {
  const routeId = event.route.id;

  // Unmatched URL — let SvelteKit render its 404, never a 500.
  if (routeId === null) return resolve(event);

  if (building) return resolve(event);

  const zone = zoneOf(routeId);

  // Public fast path: no session work for ANONYMOUS visitors. A session cookie
  // (including Auth.js chunked `.0` cookies) means a logged-in user is
  // browsing the public zone — resolve them so the global nav stays accurate.
  const hasSessionCookie =
    event.cookies.get("__Secure-authjs.session-token") !== undefined ||
    event.cookies.get("authjs.session-token") !== undefined ||
    event.cookies.get("__Secure-authjs.session-token.0") !== undefined ||
    event.cookies.get("authjs.session-token.0") !== undefined;
  if (
    zone === "api" ||
    (zone === "(public)" &&
      !needsMemberResolution(routeId) &&
      !hasSessionCookie)
  ) {
    return resolve(event);
  }

  let session;
  try {
    session =
      event.locals.member === undefined ? await event.locals.auth() : null;
  } catch (e) {
    console.error(`[500] auth lookup failed on ${event.url.pathname}:`, e);
    return guardRefusal(event, 500, "Internal Error");
  }
  const email = signedIn(session)?.user.email ?? null;

  try {
    if (event.locals.member === undefined) {
      event.locals.member = email ? await resolveMember(email) : null;
    }

    const member = event.locals.member;
    const hasSession = member !== null || !!email;
    // S9: 미등록 회원(재가입 대기)도 신청 여부가 판정에 필요하다 — 비회원과 동일 조건.
    // 루트(하이브리드 랜딩)는 공개 존이지만 AUTH-03 리디렉션 분기에 신청 여부가 필요하다.
    const needsApplicationLookup =
      email !== null &&
      (zone !== "(public)" || needsMemberResolution(routeId)) &&
      (!member || !member.registered);
    const application = needsApplicationLookup
      ? await hasApplication(email)
      : false;

    const decision = decide(routeId, {
      hasSession,
      member,
      hasApplication: application,
      pathname: event.url.pathname,
      method: event.request.method,
    });

    switch (decision.type) {
      case "allow":
        return resolve(event); // 캐시 금지는 최외곽 cacheShield가 전 응답에 부착
      case "forbidden":
        // S9: 회원 존 쓰기 게이트 — 판정은 decide가 한다(LB06-1/LB06-5).
        return guardRefusal(
          event,
          403,
          "이번 학기 등록 회원만 할 수 있는 작업입니다.",
        );
      case "redirect":
        // throw 하면 실드 핸들을 우회한다 — 캐시 금지 헤더를 직접 부착해 반환.
        return guardRedirect(event, decision.location);
      case "notFound":
        return guardRefusal(event, 404, "Not Found");
      case "misconfigured":
        // A page outside every zone means the guard cannot protect it — fail
        // closed. The route id goes to the log, not to the browser (W-35).
        console.error(`[guard] route without zone: ${routeId}`);
        return guardRefusal(event, 500, "Internal Error");
    }
  } catch (e) {
    if (e instanceof AppError && e.code === "SERVICE_UNAVAILABLE") {
      console.error(
        `[503] guard data lookup failed on ${event.url.pathname}:`,
        e,
      );
      return guardRefusal(event, 503, "일시적인 서버 오류가 발생했습니다.");
    }
    throw e;
  }
};

export const handle = sequence(
  cacheShield,
  previewBypassGuard,
  authHandle,
  memoizeAuthHandle,
  devPreviewHandle,
  zoneGuard,
);

/**
 * Shapes what an UNCAUGHT error becomes (W-22 / HS-4). Kit derives the status
 * before calling this — it cannot change 500 into anything else — so this is
 * about the body, which matters twice over:
 *
 *   1. `/api/**` answered `{"message":"Internal Error"}`, which the client's
 *      restErrorEnvelopeSchema rejects, so the admin dashboard could only say
 *      "refresh failed" no matter what broke.
 *   2. The raw exception text (Postgres DSNs, fetch URLs) must not travel to a
 *      browser. It is logged here instead.
 *
 * A data-layer outage is thrown as AppError("SERVICE_UNAVAILABLE") by
 * tables.ts; loads wrapped in httpGuard turn it into 503. One that escapes
 * uncaught (from this hook or an /api handler) still leaves as 500 — Kit
 * fixes the status before calling here. Retry-After is still missing (W-30).
 */
export const handleError: HandleServerError = ({
  error: e,
  event,
  status,
  message,
}) => {
  console.error(`[${status}] ${event.request.method} ${event.url.pathname}`, e);
  return { message, error: "SERVICE_UNAVAILABLE" };
};
