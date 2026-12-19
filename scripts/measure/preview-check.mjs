// A6 — end-to-end check of a Vercel PREVIEW deployment (dev database).
// Usage: node scripts/measure/preview-check.mjs <preview-url>
//
// Logs in as the two preview roles (dev-member, dev-admin) through the preview
// login bypass, walks the member/admin pages, runs one seminar (member
// presenter + invited speaker) and one study through the app's own form
// actions, drives system Chromium over CDP, then removes what it created
// through the app again. PASS/FAIL/SKIP/LEFTOVER lines; exit 1 on any FAIL.
//
// Secrets: the Vercel automation-bypass secret comes from
// `vercel project protection -F json` and the preview login key from the
// repo-root `.env.preview-login`. Neither is printed, written or put on a
// command line; every output line goes through redact().
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as devalue from "devalue";

const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const TIMEOUT = 45_000;
const DEV_MEMBER = "dev-member@snu.ac.kr";
const DEV_ADMIN = "dev-admin@snu.ac.kr";
const PROD_REF = "rwlvnttpaqkhpebtebif";

const target = process.argv[2];
if (!target || !/^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/.test(target)) {
  console.error(
    "usage: node scripts/measure/preview-check.mjs https://<deploy>.vercel.app",
  );
  process.exit(2);
}
const ORIGIN = new URL(target).origin;
const HOST = new URL(target).host;

// ---- secrets ------------------------------------------------------------------

/** @type {string[]} */
const secrets = [];

function bypassSecret() {
  const out = execFileSync("vercel", ["project", "protection", "-F", "json"], {
    cwd: REPO,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const doc = JSON.parse(out.slice(out.indexOf("{")));
  const entry = Object.entries(doc.protectionBypass ?? {}).find(
    ([, v]) => v?.scope === "automation-bypass",
  );
  if (!entry)
    throw new Error("no automation-bypass entry in project protection");
  return entry[0];
}

function previewLoginKey() {
  const text = fs.readFileSync(path.join(REPO, ".env.preview-login"), "utf8");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m && m[1] !== "PREVIEW_LOGIN_KEY") continue;
    let value = (m ? m[2] : line).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (value) return value;
  }
  throw new Error(".env.preview-login has no PREVIEW_LOGIN_KEY value");
}

const BYPASS = bypassSecret();
const KEY = previewLoginKey();
secrets.push(BYPASS, KEY, encodeURIComponent(KEY));

// ---- output -------------------------------------------------------------------

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** @param {string} text */
function redact(text) {
  let out = String(text);
  for (const s of secrets) if (s) out = out.split(s).join("<secret>");
  out = out.replace(
    /snumps_dev_preview=[^;\s"]+/g,
    "snumps_dev_preview=<cookie>",
  );
  out = out.replace(/_vercel_jwt=[^;\s"]+/g, "_vercel_jwt=<cookie>");
  return out.replace(EMAIL, (m) =>
    m === DEV_MEMBER || m === DEV_ADMIN ? m : "<email>",
  );
}
const log = (/** @type {string} */ line) => console.log(redact(line));
const short = (/** @type {unknown} */ v, n = 220) =>
  (typeof v === "string" ? v : (JSON.stringify(v) ?? "")).slice(0, n);

/** @type {{ kind: string, name: string, detail: string }[]} */
const results = [];
/** @param {string} name @param {unknown} ok @param {string} [detail] */
function check(name, ok, detail = "") {
  const kind = ok ? "PASS" : "FAIL";
  results.push({ kind, name, detail });
  log(`${kind}  ${name}${detail ? `  — ${detail}` : ""}`);
  return !!ok;
}
const skip = (/** @type {string} */ name, /** @type {string} */ why) => {
  results.push({ kind: "SKIP", name, detail: why });
  log(`SKIP  ${name}  — ${why}`);
};
const info = (/** @type {string} */ line) => log(`INFO  ${line}`);
/** @type {string[]} */
const leftovers = [];
const leftover = (/** @type {string} */ what) => {
  leftovers.push(what);
  log(`LEFTOVER  ${what}`);
};

// ---- HTTP ---------------------------------------------------------------------

const baseHeaders = () => ({ "x-vercel-protection-bypass": BYPASS });

/**
 * GET without following redirects.
 * @param {string} p @param {string} [cookie]
 */
async function get(p, cookie) {
  const res = await fetch(ORIGIN + p, {
    redirect: "manual",
    headers: { ...baseHeaders(), ...(cookie ? { cookie } : {}) },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return {
    status: res.status,
    location: res.headers.get("location"),
    cacheControl: res.headers.get("cache-control") ?? "",
    headers: res.headers,
    text: await res.text(),
  };
}

/**
 * The page's load data, read from SvelteKit's `__data.json` (all nodes merged).
 * @param {string} p @param {string} cookie @returns {Promise<any>}
 */
async function pageData(p, cookie) {
  const url = `${p === "/" ? "" : p.replace(/\/$/, "")}/__data.json`;
  const r = await get(url, cookie);
  if (r.status !== 200) throw new Error(`${url} → ${r.status}`);
  const doc = JSON.parse(r.text.split("\n")[0]);
  if (doc.type !== "data")
    throw new Error(`${url} → ${doc.type} ${short(doc, 120)}`);
  const merged = {};
  for (const node of doc.nodes ?? [])
    if (node?.type === "data")
      Object.assign(merged, devalue.unflatten(node.data));
  return merged;
}

/**
 * A form action posted like `use:enhance` does; the ActionResult unpacked.
 * @param {string} p @param {string | null} name
 * @param {Record<string, string | string[]>} fields @param {string} cookie
 * @returns {Promise<any>}
 */
async function action(p, name, fields, cookie) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields))
    for (const item of Array.isArray(v) ? v : [v]) body.append(k, item);
  const res = await fetch(`${ORIGIN}${p}${name ? `?/${name}` : ""}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      ...baseHeaders(),
      origin: ORIGIN,
      "x-sveltekit-action": "true",
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
      cookie,
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const text = await res.text();
  /** @type {any} */
  let result;
  try {
    result = JSON.parse(text);
    if (typeof result.data === "string")
      result.data = devalue.parse(result.data);
  } catch {
    result = { type: "raw", text: text.slice(0, 300) };
  }
  result.httpStatus = res.status;
  return result;
}
const ok = (/** @type {any} */ r) => r?.type === "success";
const brief = (/** @type {any} */ r) =>
  `http ${r?.httpStatus} ${short({ type: r?.type, status: r?.status, data: r?.data, error: r?.error, message: r?.message, text: r?.text }, 260)}`;

/**
 * Serverless instances keep a table cache (up to ~15 s); a read right after a
 * write may land on another instance. Poll until the predicate holds.
 * @template T @param {() => Promise<T>} read @param {(v: T) => unknown} pred
 * @returns {Promise<T>}
 */
async function eventually(read, pred, ms = 45_000) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try {
      last = await read();
      if (pred(last)) return last;
    } catch (e) {
      last = /** @type {any} */ ({ error: String(e) });
    }
    if (Date.now() > end) return last;
    await new Promise((r) => setTimeout(r, 3000));
  }
}

/** Preview login: GET /?dev_preview=<role>&key=… answers 303 + signed cookie. */
async function login(/** @type {"member" | "admin"} */ role) {
  const res = await fetch(
    `${ORIGIN}/?dev_preview=${role}&key=${encodeURIComponent(KEY)}`,
    {
      redirect: "manual",
      headers: baseHeaders(),
      signal: AbortSignal.timeout(TIMEOUT),
    },
  );
  await res.text();
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.startsWith("snumps_dev_preview="));
  check(
    `login ${role}: 303 with signed preview cookie, key not echoed in location`,
    res.status === 303 &&
      !!cookie &&
      !(res.headers.get("location") ?? "").includes("key="),
    `status ${res.status}, location ${res.headers.get("location")}`,
  );
  if (!cookie) throw new Error(`preview login failed for ${role}`);
  secrets.push(cookie.slice("snumps_dev_preview=".length));
  return cookie;
}

// ---- dates (KST) --------------------------------------------------------------

const KST = 9 * 3_600_000;
const kstLocal = (/** @type {number} */ ms) =>
  new Date(ms + KST).toISOString().slice(0, 16);
const daysAhead = (/** @type {number} */ d, hhmm = "19:00") =>
  `${kstLocal(Date.now() + d * 86_400_000).slice(0, 10)}T${hhmm}`;
const STAMP = kstLocal(Date.now()).replace(/[-:]/g, "").replace("T", "-");
const TAG = `[자동확인 ${STAMP}]`;

// ---- run ----------------------------------------------------------------------

log(`== A6 preview check @ ${ORIGIN}  tag ${TAG}`);
if (ORIGIN.includes(PROD_REF)) throw new Error("refusing a production URL");

const MEMBER = await login("member");
const ADMIN = await login("admin");

/** State of what this run created, for cleanup. */
const made = {
  requestId: "",
  seminarId: "",
  eventId: "",
  activityId: "",
  speakerId: "",
  studyRequestId: "",
  studyId: "",
  sessionEventId: "",
  sessionActivityId: "",
  /** @type {{ eventId: string, id: string }[]} */
  queueRows: [],
};
let memberId = "";
let adminId = "";

const EXT = {
  name: `${TAG} 초청연사`,
  affiliation: "A6 검증기관",
  bio: `자동 확인용 연사 소개 ${STAMP}`,
  email: `a6-speaker-${STAMP.replace("-", "")}@example.org`,
};
const SEMINAR_TITLE = `${TAG} 세미나`;
const STUDY_TITLE = `${TAG} 스터디`;

try {
  await flow1();
  await flow2();
  await flow3();
  await flow4();
  await flow5();
  await flow6();
  await flow7();
} catch (e) {
  check(
    "run aborted by an exception",
    false,
    short(String(e?.stack ?? e), 400),
  );
} finally {
  await cleanup();
}

const failed = results.filter((r) => r.kind === "FAIL");
log(
  `\n== A6 preview check: ${results.filter((r) => r.kind === "PASS").length} pass, ${failed.length} fail, ${results.filter((r) => r.kind === "SKIP").length} skip, ${leftovers.length} leftover`,
);
for (const f of failed) log(`   FAIL ${f.name}  ${f.detail}`);
for (const l of leftovers) log(`   LEFTOVER ${l}`);
process.exitCode = failed.length ? 1 : 0;

// ---- 7. charter (read-only) ------------------------------------------------------

async function flow7() {
  log("\n-- 7. charter pages (read-only)");
  const page = await get("/about/charter");
  const articles = new Set(
    [...page.text.matchAll(/id="제(\d+)조"/g)].map((m) => m[1]),
  ).size;
  check(
    "7 /about/charter renders the current edition from the database",
    page.status === 200 && articles >= 31 && page.text.includes('id="부칙"'),
    `status ${page.status}, articles ${articles}`,
  );
  const history = await get("/about/charter/history");
  const amendmentIds = [
    ...new Set(
      [
        ...history.text.matchAll(/\/about\/charter\/amendments\/([^"#?/]+)/g),
      ].map((m) => m[1]),
    ),
  ];
  check(
    "7 history lists at least one amendment",
    history.status === 200 && amendmentIds.length >= 1,
    `status ${history.status}, amendments ${amendmentIds.length}`,
  );
  if (amendmentIds[0]) {
    const a = await get(`/about/charter/amendments/${amendmentIds[0]}`);
    check(
      "7 amendment page shows the comparison table",
      a.status === 200 &&
        a.text.includes("개정 전") &&
        a.text.includes("개정 후"),
      `status ${a.status}`,
    );
  }
  const old = await get("/about/charter/history/2024-11-29");
  check(
    "7 old history URL redirects",
    old.status === 308,
    `status ${old.status}`,
  );
  for (const [who, cookie, want] of [
    ["admin", ADMIN, 200],
    ["member", MEMBER, 404],
  ]) {
    const r = await get("/admin/charter", cookie);
    check(
      `7 /admin/charter as ${who} → ${want}`,
      r.status === want,
      `status ${r.status}`,
    );
  }
  if (amendmentIds[0]) {
    const e = await get(`/admin/charter/amendments/${amendmentIds[0]}`, ADMIN);
    check(
      "7 admin amendment page opens (record fill for the imported amendment)",
      e.status === 200,
      `status ${e.status}`,
    );
  }
}

// ---- 1. page access -------------------------------------------------------------

async function flow1() {
  log("\n-- 1. page access per role");
  const memberPages = [
    "/",
    "/seminar/apply",
    "/study",
    "/study/apply",
    "/events/manage",
    "/settings/notifications",
    "/archive/seminars",
  ];
  const adminPages = [
    "/admin",
    "/admin/seminars",
    "/admin/activities",
    "/admin/studies",
    "/admin/speakers",
    "/admin/members",
  ];
  for (const [role, cookie] of /** @type {const} */ ([
    ["member", MEMBER],
    ["admin", ADMIN],
  ])) {
    for (const p of memberPages) {
      const r = await get(p, cookie);
      check(
        `1 ${role} GET ${p} → 200, no-store`,
        r.status === 200 && r.cacheControl.includes("no-store"),
        `${r.status} cache-control "${r.cacheControl}"`,
      );
    }
    for (const p of adminPages) {
      const r = await get(p, cookie);
      const refused =
        r.status !== 200 &&
        (r.status !== 303 || !(r.location ?? "").startsWith("/admin"));
      check(
        `1 ${role} GET ${p} → ${role === "admin" ? "200" : "refused"}, no-store`,
        (role === "admin" ? r.status === 200 : refused) &&
          r.cacheControl.includes("no-store"),
        `${r.status}${r.location ? ` → ${r.location}` : ""} cache-control "${r.cacheControl}"`,
      );
    }
  }
  const self = await pageData("/seminar/apply", MEMBER);
  memberId = self.initialPresenters?.[0]?.id ?? "";
  const selfAdmin = await pageData("/seminar/apply", ADMIN);
  adminId = selfAdmin.initialPresenters?.[0]?.id ?? "";
  check(
    "1 both roles resolve to real dev accounts (member ids from the apply form)",
    !!memberId &&
      !!adminId &&
      memberId !== adminId &&
      !memberId.startsWith("dev-preview-") &&
      !adminId.startsWith("dev-preview-"),
    `member ${memberId ? "ok" : "missing"}, admin ${adminId ? "ok" : "missing"}`,
  );
}

// ---- 2. seminar request → approve → schedule → publish ---------------------------

async function flow2() {
  log("\n-- 2. seminar: member presenter + invited speaker");
  const applied = await action(
    "/seminar/apply",
    null,
    {
      kind: "irregular",
      title: SEMINAR_TITLE,
      description: `자동 확인용 세미나 설명 ${STAMP}`,
      prerequisites: "",
      duration: "60분",
      preferredTiming: "",
      presenterIds: memberId,
      [`presenterEmail:${memberId}`]: DEV_MEMBER,
      externalSpeakerId: "",
      externalSpeakerName: EXT.name,
      externalSpeakerAffiliation: EXT.affiliation,
      externalSpeakerBio: EXT.bio,
      externalSpeakerEmail: EXT.email,
    },
    MEMBER,
  );
  if (
    !check("2 member submits the seminar request", ok(applied), brief(applied))
  )
    return;

  const adminData = await eventually(
    () => pageData("/admin", ADMIN),
    (d) => d.streamed?.seminarRequests?.some((r) => r.title === SEMINAR_TITLE),
  );
  const req = adminData.streamed?.seminarRequests?.find(
    (r) => r.title === SEMINAR_TITLE,
  );
  made.requestId = req?.id ?? "";
  check(
    "2 request is in the admin review queue with the invited speaker line",
    !!req &&
      String(req.speakerLine ?? "").includes(
        `${EXT.name} (${EXT.affiliation}, 초청)`,
      ),
    short(req?.speakerLine ?? "not found"),
  );
  if (!req) return;

  const approved = await action(
    "/admin",
    "approveSeminar",
    { id: req.id },
    ADMIN,
  );
  if (!check("2 admin approves the request", ok(approved), brief(approved)))
    return;

  const sem = await eventually(
    () => pageData("/admin/seminars", ADMIN),
    (d) => d.dashboard?.seminars?.some((s) => s.title === SEMINAR_TITLE),
  );
  const row = sem.dashboard?.seminars?.find((s) => s.title === SEMINAR_TITLE);
  made.seminarId = row?.id ?? "";
  check(
    "2 approval created an unscheduled seminar",
    row?.publicationStatus === "unscheduled",
    short(row ? { status: row.publicationStatus } : "not found"),
  );
  if (!row) return;
  const record = sem.records?.find((r) => r.id === row.id);
  made.speakerId = record?.externals?.[0]?.speakerId ?? "";
  check(
    "2 seminar keeps one member presenter and the invited speaker linked to the speaker list",
    record?.presenters?.length === 1 &&
      record.presenters[0].id === memberId &&
      record?.externals?.length === 1 &&
      !!made.speakerId,
    short({
      presenters: record?.presenters?.length,
      externals: record?.externals?.length,
      speakerId: !!made.speakerId,
    }),
  );
  const speakers = await pageData("/admin/speakers", ADMIN);
  check(
    "2 /admin/speakers lists the registered invited speaker",
    speakers.speakers?.some(
      (s) => s.id === made.speakerId && s.name === EXT.name,
    ),
  );

  const scheduled = await action(
    "/admin/seminars",
    "scheduleSeminar",
    {
      seminarId: row.id,
      startsAtLocal: daysAhead(3),
      endsAtLocal: daysAhead(3, "21:00"),
      location: "자동확인 장소",
    },
    ADMIN,
  );
  if (!check("2 admin schedules the seminar", ok(scheduled), brief(scheduled)))
    return;
  const published = await action(
    "/admin/seminars",
    "publishSeminar",
    { seminarId: row.id },
    ADMIN,
  );
  if (!check("2 admin publishes the seminar", ok(published), brief(published)))
    return;
  made.eventId = published.data?.eventId ?? "";
  made.activityId = published.data?.activityId ?? "";
  check(
    "2 publish created the activity and attendance event",
    !!made.eventId && !!made.activityId,
  );

  const line = `${EXT.name} (${EXT.affiliation}, 초청)`;
  const list = await eventually(
    () => get("/archive/seminars"),
    (r) => r.text.includes(SEMINAR_TITLE),
  );
  check(
    "2 public archive lists the seminar with the invited-speaker line",
    list.status === 200 &&
      list.text.includes(SEMINAR_TITLE) &&
      list.text.includes(line),
    `status ${list.status}`,
  );
  const detail = await get(`/archive/seminars/${row.id}`);
  check(
    "2 public archive detail shows the speaker line and bio",
    detail.status === 200 &&
      detail.text.includes(line) &&
      detail.text.includes(EXT.bio),
    `status ${detail.status}`,
  );
  const adminBoard = await get("/admin/seminars", ADMIN);
  check(
    "2 control: the admin board does carry the contact email",
    adminBoard.text.includes(EXT.email),
  );
  const pages = [
    ["anon /", "/", undefined],
    ["anon /archive/seminars", "/archive/seminars", undefined],
    [`anon /archive/seminars/<id>`, `/archive/seminars/${row.id}`, undefined],
    ["member /", "/", MEMBER],
    ["member /archive/seminars", "/archive/seminars", MEMBER],
    ["member /events/manage", "/events/manage", MEMBER],
    ["member /seminar/apply", "/seminar/apply", MEMBER],
  ];
  for (const [label, p, cookie] of pages) {
    const r = await get(/** @type {string} */ (p), cookie);
    check(
      `2 invited speaker's email absent from ${label}`,
      r.status === 200 && !r.text.includes(EXT.email),
      `status ${r.status}`,
    );
  }
  const dash = await get("/", MEMBER);
  check(
    "2 member dashboard shows the published seminar",
    dash.text.includes(SEMINAR_TITLE),
  );
}

// ---- 3. attendance ------------------------------------------------------------

async function flow3() {
  log("\n-- 3. attendance");
  if (!made.eventId)
    return skip("3 attendance", "no published seminar event (flow 2 failed)");
  const admin = await eventually(
    () => pageData("/admin", ADMIN),
    (d) => d.streamed?.events?.some((e) => e.id === made.eventId),
  );
  const ev = admin.streamed?.events?.find((e) => e.id === made.eventId);
  check(
    "3 the seminar's attendance event is active on the admin dashboard",
    ev?.status === "active",
    short(ev ? { status: ev.status } : "not found"),
  );
  if (!ev) return;
  const attendPath = ev.attendancePath;
  const page = await get(attendPath, MEMBER);
  check(
    "3 member opens the check-in page; it names the invited speaker, no email",
    page.status === 200 &&
      page.text.includes(EXT.name) &&
      !page.text.includes(EXT.email),
    `status ${page.status}`,
  );
  const mine = await action(attendPath, "attend", {}, MEMBER);
  check("3 member (presenter) checks in", ok(mine), brief(mine));
  const theirs = await action(attendPath, "attend", {}, ADMIN);
  check(
    "3 admin account checks in as a non-presenter attendee",
    ok(theirs),
    brief(theirs),
  );
  const again = await action(attendPath, "attend", {}, MEMBER);
  check(
    "3 a second check-in by the member is refused",
    !ok(again),
    brief(again),
  );

  const queue = await eventually(
    () => pageData("/admin", ADMIN),
    (d) =>
      (d.streamed?.attendanceQueue ?? []).filter(
        (q) => q.eventId === made.eventId,
      ).length >= 2,
  );
  const rows = (queue.streamed?.attendanceQueue ?? []).filter(
    (q) => q.eventId === made.eventId,
  );
  made.queueRows = rows.map((q) => ({ eventId: q.eventId, id: q.id }));
  check(
    "3 admin queue has both pending check-ins",
    rows.length === 2 &&
      rows.some((q) => q.member?.id === memberId) &&
      rows.some((q) => q.member?.id === adminId) &&
      rows.every((q) => q.status === "pending"),
    short(
      rows.map((q) => ({
        who: q.member?.id === memberId ? "member" : "admin",
        status: q.status,
      })),
    ),
  );
  for (const q of rows) {
    const r = await action(
      "/admin",
      "approveAttendance",
      { eventId: q.eventId, id: q.id },
      ADMIN,
    );
    check(
      `3 admin approves the ${q.member?.id === memberId ? "member" : "admin"} check-in`,
      ok(r),
      brief(r),
    );
  }
  const acts = await eventually(
    () => pageData("/admin/activities", ADMIN),
    (d) => {
      const a = d.activities?.find((x) => x.id === made.activityId);
      return (
        a?.attendeeIds?.includes(memberId) && a?.attendeeIds?.includes(adminId)
      );
    },
  );
  const act = acts.activities?.find((x) => x.id === made.activityId);
  check(
    "3 the seminar's activity credits the member and the approved attendee",
    act?.attendeeIds?.includes(memberId) && act?.attendeeIds?.includes(adminId),
    short({ attendees: act?.attendeeIds?.length ?? "no activity" }),
  );
  const after = await pageData("/admin", ADMIN);
  check(
    "3 no pending check-ins remain for the event",
    !(after.streamed?.attendanceQueue ?? []).some(
      (q) => q.eventId === made.eventId,
    ),
  );
  const managed = await pageData("/events/manage", MEMBER);
  const m = managed.managedSeminars?.find((s) => s.id === made.eventId);
  check(
    "3 presenter's /events/manage lists the seminar",
    !!m,
    short(m ? { attendance: m.nonApplicantAttendanceCount } : "not listed"),
  );
}

// ---- 4. admin record edit + study ----------------------------------------------

async function flow4() {
  log("\n-- 4. admin record edit, study");
  if (made.seminarId) {
    const sem = await pageData("/admin/seminars", ADMIN);
    const rec = sem.records?.find((r) => r.id === made.seminarId);
    const newDescription = `자동 확인용 수정된 설명 ${STAMP}`;
    const edited = await action(
      "/admin/seminars",
      "update",
      {
        id: made.seminarId,
        title: SEMINAR_TITLE,
        semester: rec?.term ?? "",
        description: newDescription,
        kind: rec?.kind ?? "irregular",
        durationMinutes:
          rec?.durationMinutes == null ? "" : String(rec.durationMinutes),
        prerequisites: rec?.prerequisites ?? "",
      },
      ADMIN,
    );
    check(
      "4 admin edits the seminar record (description)",
      ok(edited),
      brief(edited),
    );
    const detail = await eventually(
      () => get(`/archive/seminars/${made.seminarId}`),
      (r) => r.text.includes(newDescription),
    );
    check(
      "4 the public detail shows the new description, speakers untouched",
      detail.text.includes(newDescription) &&
        detail.text.includes(`${EXT.name} (${EXT.affiliation}, 초청)`),
    );
  } else skip("4 seminar record edit", "no seminar (flow 2 failed)");

  // study: member request → admin approve → organizer adds a session
  const form = await pageData("/study/apply", MEMBER);
  const sent = await action(
    "/study/apply",
    "submit",
    {
      title: STUDY_TITLE,
      textbook: "자동 확인용 교재",
      description: `자동 확인용 스터디 설명입니다 ${STAMP}`,
      semester: form.defaultSemester ?? "",
    },
    MEMBER,
  );
  check(
    "4 member submits a study request (/study/apply ?/submit)",
    ok(sent),
    brief(sent),
  );
  if (ok(sent)) {
    const q = await eventually(
      () => pageData("/admin", ADMIN),
      (d) => d.streamed?.studyRequests?.some((r) => r.title === STUDY_TITLE),
    );
    const sreq = q.streamed?.studyRequests?.find(
      (r) => r.title === STUDY_TITLE,
    );
    made.studyRequestId = sreq?.id ?? "";
    if (!check("4 study request reaches the admin queue", !!sreq)) return;
    const appr = await action("/admin", "approveStudy", { id: sreq.id }, ADMIN);
    if (!check("4 admin approves the study", ok(appr), brief(appr))) return;
  } else {
    const mine = await pageData("/study/apply", MEMBER);
    check(
      "4 the refused study request stored nothing",
      !(mine.myRequests ?? []).some((r) => r.title === STUDY_TITLE),
    );
    skip(
      "4 admin approves the member's study request",
      "no request could be submitted; the session flow continues on a study the admin creates (/admin/studies?/create, organizer = dev-member)",
    );
    const adminStudies = await pageData("/admin/studies", ADMIN);
    const createdStudy = await action(
      "/admin/studies",
      "create",
      {
        title: STUDY_TITLE,
        semester: adminStudies.currentTerm ?? form.defaultSemester ?? "",
        description: `자동 확인용 스터디 설명입니다 ${STAMP}`,
        textbook: "자동 확인용 교재",
        note: "",
        organizerId: memberId,
      },
      ADMIN,
    );
    if (
      !check(
        "4 admin creates the study record with dev-member as organizer",
        ok(createdStudy),
        brief(createdStudy),
      )
    )
      return;
  }
  const studies = await eventually(
    () => pageData("/admin/studies", ADMIN),
    (d) => d.records?.some((s) => s.title === STUDY_TITLE),
  );
  const study = studies.records?.find((s) => s.title === STUDY_TITLE);
  made.studyId = study?.id ?? "";
  check(
    "4 the study has dev-member as organizer",
    study?.organizerIds?.includes(memberId),
    short(
      study
        ? { status: study.status, organizers: study.organizerIds?.length }
        : "not found",
    ),
  );
  if (!study) return;
  const sessionTitle = `${TAG} 스터디 1회차`;
  const created = await action(
    `/study/${study.id}/manage`,
    "createSession",
    { date: daysAhead(2), title: sessionTitle },
    MEMBER,
  );
  check("4 organizer adds a study session", ok(created), brief(created));
  const manage = await eventually(
    () => pageData(`/study/${study.id}/manage`, MEMBER),
    (d) => d.sessions?.some((s) => s.title === sessionTitle),
  );
  const session = manage.sessions?.find((s) => s.title === sessionTitle);
  made.sessionEventId = session?.eventId ?? "";
  check(
    "4 the session appears on the organizer hub",
    !!session,
    short(
      session ? { no: session.sessionNo, status: session.status } : "not found",
    ),
  );
  const notOrganizer = await action(
    `/study/${study.id}/manage`,
    "createSession",
    { date: daysAhead(4), title: `${TAG} 남의 회차` },
    ADMIN,
  );
  check(
    "4 a non-organizer (admin account on the member route) cannot add a session",
    !ok(notOrganizer),
    brief(notOrganizer),
  );
}

// ---- 5. authorization -----------------------------------------------------------

async function flow5() {
  log("\n-- 5. authorization");
  const id = made.seminarId;
  if (!id)
    return skip("5 member calls an admin action", "no seminar to aim at");
  const before = (await pageData("/admin/seminars", ADMIN)).records?.find(
    (r) => r.id === id,
  );
  const r = await action(
    "/admin/seminars",
    "update",
    {
      id,
      title: `${TAG} 회원이 바꾼 제목`,
      semester: before?.term ?? "",
      description: "회원이 바꾼 설명",
      kind: before?.kind ?? "irregular",
    },
    MEMBER,
  );
  // The admin zone conceals itself from non-admins: 404, not 403
  // (src/lib/server/guards/zone.ts, case "(admin)").
  const refusedStatus =
    [403, 404].includes(r.httpStatus) ||
    r.status === 403 ||
    r.data?.error === "FORBIDDEN";
  check(
    "5 member's POST /admin/seminars?/update is refused (404 concealment or 403)",
    !ok(r) && refusedStatus,
    brief(r),
  );
  await new Promise((res) => setTimeout(res, 2000));
  const after = (await pageData("/admin/seminars", ADMIN)).records?.find(
    (x) => x.id === id,
  );
  check(
    "5 …and nothing was written",
    after?.title === before?.title &&
      after?.description === before?.description,
    short({
      title: after?.title === before?.title,
      description: after?.description === before?.description,
    }),
  );
  const q = await fetch(`${ORIGIN}/api/admin/seminar-requests`, {
    headers: { ...baseHeaders(), cookie: MEMBER },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  await q.text();
  check(
    "5 member cannot read the admin request queue API (401/403/404)",
    [401, 403, 404].includes(q.status),
    `status ${q.status}`,
  );

  // Roster download: admin only; the bytes hold contact data, so only the
  // status, type and size are looked at — nothing is saved or printed.
  for (const [who, cookie, want] of [
    ["admin", ADMIN, 200],
    ["member", MEMBER, 404],
  ]) {
    const r = await fetch(`${ORIGIN}/api/admin/members-export?term=all`, {
      headers: { ...baseHeaders(), cookie },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const bytes = Buffer.from(await r.arrayBuffer());
    const type = r.headers.get("content-type") ?? "";
    check(
      `5 roster export as ${who} → ${want}`,
      r.status === want &&
        (want !== 200 ||
          (type.includes("spreadsheetml") &&
            bytes.subarray(0, 2).toString() === "PK" &&
            (r.headers.get("cache-control") ?? "").includes("no-store"))),
      `status ${r.status}${want === 200 ? `, ${bytes.length} bytes` : ""}`,
    );
  }
}

// ---- 6. browser -----------------------------------------------------------------

async function flow6() {
  log("\n-- 6. browser (system Chromium over CDP)");
  const bin = process.env.CHROMIUM ?? "/home/toxiclemon/.local/bin/chromium";
  if (!fs.existsSync(bin))
    return skip("6 browser pass", `no Chromium at ${bin}`);
  const port = 9300 + Math.floor(Math.random() * 500);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "a6-cdp-"));
  const chrome = spawn(
    bin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--no-first-run",
      // only the preview host resolves; everything else fails before a byte is sent
      `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${HOST}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const sleep = (/** @type {number} */ ms) =>
    new Promise((r) => setTimeout(r, ms));
  try {
    let wsUrl;
    for (let i = 0; i < 75 && !wsUrl; i++) {
      await sleep(200);
      try {
        const list = await (
          await fetch(`http://127.0.0.1:${port}/json/list`)
        ).json();
        wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
      } catch {
        // DevTools endpoint not up yet
      }
    }
    if (!check("6 Chromium DevTools endpoint up", !!wsUrl)) return;
    const ws = new WebSocket(wsUrl);
    await new Promise((r) => ws.addEventListener("open", r));
    let seq = 0;
    const pending = new Map();
    /** @type {Map<string, (p: any) => void>} */
    const waiters = new Map();
    /** @type {string[]} */
    let consoleErrors = [];
    /** @type {string[]} */
    let failedSameOrigin = [];
    /** @type {Set<string>} */
    const offOrigin = new Set();
    const urls = new Map();
    const sameOrigin = (/** @type {string} */ u) => u.startsWith(ORIGIN);
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
        return;
      }
      const p = msg.params;
      waiters.get(msg.method)?.(p);
      switch (msg.method) {
        case "Runtime.exceptionThrown":
          consoleErrors.push(
            `exception: ${p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text}`.slice(
              0,
              200,
            ),
          );
          break;
        case "Runtime.consoleAPICalled":
          if (p.type === "error")
            consoleErrors.push(
              `console.error: ${p.args.map((a) => a.value ?? a.description).join(" ")}`.slice(
                0,
                200,
              ),
            );
          break;
        case "Log.entryAdded": {
          const e = p.entry;
          if (e.level !== "error") break;
          if (e.source === "network" && e.url && !sameOrigin(e.url)) {
            offOrigin.add(new URL(e.url).host);
            break;
          }
          consoleErrors.push(
            `log(${e.source}): ${e.text} ${e.url ?? ""}`.slice(0, 200),
          );
          break;
        }
        case "Network.requestWillBeSent":
          urls.set(p.requestId, p.request.url);
          break;
        case "Network.responseReceived":
          if (sameOrigin(p.response.url) && p.response.status >= 400)
            failedSameOrigin.push(
              `${p.response.status} ${p.response.url.slice(ORIGIN.length)}`,
            );
          break;
        case "Network.loadingFailed": {
          const u = urls.get(p.requestId) ?? "";
          if (sameOrigin(u) && !p.canceled)
            failedSameOrigin.push(`${p.errorText} ${u.slice(ORIGIN.length)}`);
          else if (!sameOrigin(u) && u.startsWith("http"))
            offOrigin.add(new URL(u).host);
          break;
        }
      }
    });
    const send = (/** @type {string} */ method, params = {}) =>
      new Promise((r) => {
        const id = ++seq;
        pending.set(id, r);
        ws.send(JSON.stringify({ id, method, params }));
      });
    const once = (/** @type {string} */ method, ms = TIMEOUT) =>
      new Promise((resolve) => {
        const t = setTimeout(() => {
          waiters.delete(method);
          resolve(null);
        }, ms);
        waiters.set(method, (p) => {
          clearTimeout(t);
          waiters.delete(method);
          resolve(p);
        });
      });
    const evaluate = async (/** @type {string} */ expression) =>
      (await send("Runtime.evaluate", { expression, returnByValue: true }))
        .result?.result?.value;

    await send("Runtime.enable");
    await send("Log.enable");
    await send("Network.enable");
    await send("Page.enable");

    const pagesFor = {
      member: [
        "/",
        "/seminar/apply",
        "/study",
        "/study/apply",
        "/events/manage",
        "/settings/notifications",
        "/archive/seminars",
        made.seminarId ? `/archive/seminars/${made.seminarId}` : "/members",
      ],
      admin: [
        "/admin",
        "/admin/seminars",
        "/admin/activities",
        "/admin/studies",
        "/admin/speakers",
        "/admin/members",
        "/",
        "/archive/seminars",
      ],
    };
    for (const [role, cookie] of /** @type {const} */ ([
      ["member", MEMBER],
      ["admin", ADMIN],
    ])) {
      await send("Network.clearBrowserCookies");
      // The bypass header only for the first navigation: Vercel answers it with
      // its own bypass cookie, so later requests carry no secret at all.
      await send("Network.setExtraHTTPHeaders", {
        headers: {
          "x-vercel-protection-bypass": BYPASS,
          "x-vercel-set-bypass-cookie": "samesitenone",
        },
      });
      await send("Network.setCookie", {
        name: "snumps_dev_preview",
        value: cookie.slice("snumps_dev_preview=".length),
        url: ORIGIN,
        secure: true,
        httpOnly: true,
        sameSite: "Lax",
      });
      let first = true;
      for (const p of pagesFor[role]) {
        consoleErrors = [];
        failedSameOrigin = [];
        const loaded = once("Page.loadEventFired");
        await send("Page.navigate", { url: ORIGIN + p });
        const fired = await loaded;
        await sleep(2500); // hydration and the first client fetches
        if (first) {
          await send("Network.setExtraHTTPHeaders", { headers: {} });
          first = false;
        }
        const state = await evaluate(
          `({ path: location.pathname, title: document.title, h: document.body?.innerText?.length ?? 0, err: !!document.querySelector('[data-sveltekit-error], .error-page') })`,
        );
        const where = state?.path ?? "?";
        check(
          `6 ${role} ${p}: loads at ${p}, 0 console errors, 0 failed same-origin requests`,
          !!fired &&
            where === p.split("?")[0] &&
            consoleErrors.length === 0 &&
            failedSameOrigin.length === 0,
          short(
            {
              landed: where,
              title: state?.title,
              consoleErrors,
              failed: failedSameOrigin,
            },
            400,
          ),
        );
      }
    }
    if (offOrigin.size)
      info(
        `6 off-origin requests the browser was kept from: ${[...offOrigin].join(", ")}`,
      );
    ws.close();
  } finally {
    chrome.kill();
    await sleep(500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

// ---- 7. cleanup -----------------------------------------------------------------

async function cleanup() {
  log("\n-- 7. cleanup through the app");
  // 7a. seminar: drop the check-ins (takes the credit back), cancel, delete
  if (made.eventId) {
    const admin = await pageData("/admin", ADMIN).catch(() => null);
    const queued = (admin?.streamed?.attendanceQueue ?? []).filter(
      (q) => q.eventId === made.eventId,
    );
    const rows = [
      ...made.queueRows,
      ...queued.map((q) => ({ eventId: q.eventId, id: q.id })),
    ].filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i);
    for (const q of rows) {
      const r = await action("/admin", "deleteAttendanceRecord", q, ADMIN);
      check(`7 admin deletes check-in record ${q.id}`, ok(r), brief(r));
    }
  }
  if (made.seminarId) {
    const cancel = await action(
      "/admin/seminars",
      "cancelSeminar",
      { seminarId: made.seminarId },
      ADMIN,
    );
    check("7 admin cancels the test seminar", ok(cancel), brief(cancel));
    await eventually(
      () => pageData("/admin/seminars", ADMIN),
      (d) =>
        d.dashboard?.seminars?.find((s) => s.id === made.seminarId)
          ?.publicationStatus === "cancelled",
    );
    const del = await action(
      "/admin/seminars",
      "delete",
      { id: made.seminarId },
      ADMIN,
    );
    check("7 admin deletes the test seminar record", ok(del), brief(del));
    if (!ok(del))
      leftover(
        `seminar ${made.seminarId} (event ${made.eventId}, activity ${made.activityId})`,
      );
  } else if (made.requestId) {
    const rej = await action(
      "/admin",
      "rejectSeminar",
      { id: made.requestId },
      ADMIN,
    );
    check("7 admin rejects the unapproved test request", ok(rej), brief(rej));
  }
  if (made.speakerId) {
    const del = await action(
      "/admin/speakers",
      "delete",
      { id: made.speakerId },
      ADMIN,
    );
    check(
      "7 admin deletes the invited speaker from the list",
      ok(del),
      brief(del),
    );
    if (!ok(del)) leftover(`speaker ${made.speakerId}`);
  }
  // 7b. study: delete the session's event and activity, then the study
  if (made.studyId) {
    const acts = await pageData("/admin/activities", ADMIN).catch(() => null);
    const sessionActs = (acts?.activities ?? []).filter(
      (a) => a.studyId === made.studyId,
    );
    for (const a of sessionActs)
      for (const eid of a.linkedEventIds ?? []) {
        const r = await action("/admin", "deleteEvent", { id: eid }, ADMIN);
        check(`7 admin deletes study session event ${eid}`, ok(r), brief(r));
        if (!ok(r)) leftover(`study session event ${eid}`);
      }
    for (const a of sessionActs) {
      const r = await action(
        "/admin/activities",
        "delete",
        { id: a.id },
        ADMIN,
      );
      check(`7 admin deletes study session activity ${a.id}`, ok(r), brief(r));
      if (!ok(r)) leftover(`study session activity ${a.id}`);
    }
    const r = await action(
      "/admin/studies",
      "delete",
      { id: made.studyId },
      ADMIN,
    );
    check("7 admin deletes the test study", ok(r), brief(r));
    if (!ok(r)) leftover(`study ${made.studyId}`);
  } else if (made.studyRequestId) {
    const rej = await action(
      "/admin",
      "rejectStudy",
      { id: made.studyRequestId },
      ADMIN,
    );
    check("7 admin rejects the unapproved study request", ok(rej), brief(rej));
  }

  // 7c. verify through the admin lists
  const gone = (/** @type {any} */ v) => !JSON.stringify(v ?? {}).includes(TAG);
  const lists = [
    ["/admin/seminars", (d) => [d.dashboard, d.records]],
    ["/admin/studies", (d) => [d.records, d.requests]],
    ["/admin/activities", (d) => d.activities],
    ["/admin/speakers", (d) => d.speakers],
    [
      "/admin",
      (d) => [
        d.streamed?.events,
        d.streamed?.seminarRequests,
        d.streamed?.studyRequests,
        d.streamed?.attendanceQueue,
      ],
    ],
  ];
  for (const [p, pick] of lists) {
    const d = await eventually(
      () => pageData(/** @type {string} */ (p), ADMIN),
      (x) => gone(/** @type {any} */ (pick)(x)),
    );
    check(
      `7 no test record left in ${p}`,
      !d?.error && gone(/** @type {any} */ (pick)(d)),
      d?.error ?? "",
    );
  }
  const pub = await eventually(
    () => get("/archive/seminars"),
    (r) => !r.text.includes(TAG),
  );
  check(
    "7 public archive no longer lists the test seminar",
    !pub.text.includes(TAG),
  );

  // Requests are history: approval/deletion closes them, nothing removes them.
  if (made.requestId)
    leftover(
      `seminar-requests row ${made.requestId} (closed; requests have no delete action)`,
    );
  if (made.studyRequestId)
    leftover(
      `study-requests row ${made.studyRequestId} (approved; requests have no delete action)`,
    );
}
