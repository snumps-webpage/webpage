// Real-browser check of the dashboard buttons: drives system Chromium over the
// DevTools protocol (no Playwright). Run ui-setup.mjs first.
// Usage: node scripts/measure/ui-cdp.mjs [cookie-file]   (BASE, CHROMIUM env optional)
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BASE, MEASURE_DIR, memberIdOf, setClock } from "./lib.mjs";

const base = BASE;
const cookieFile = process.argv[2] ?? path.join(MEASURE_DIR, "ui-cookie.txt");
const cookie = fs.readFileSync(cookieFile, "utf8").trim();
const port = 9300 + Math.floor(Math.random() * 500);
fs.mkdirSync(MEASURE_DIR, { recursive: true });
const profile = fs.mkdtempSync(path.join(MEASURE_DIR, "cdp-"));
const chrome = spawn(
  process.env.CHROMIUM ?? "chromium",
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    // The measured app is local; keep the browser off the network (web fonts,
    // Chromium's own background requests).
    "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let wsUrl;
for (let i = 0; i < 50 && !wsUrl; i++) {
  await sleep(200);
  try {
    const list = await (
      await fetch(`http://127.0.0.1:${port}/json/list`)
    ).json();
    wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
  } catch {
    // DevTools endpoint not up yet — retry
  }
}
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0;
const pending = new Map();
const consoleErrors = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === "Fetch.requestPaused") onPaused(msg.params);
  if (msg.method === "Network.requestWillBeSent") {
    const { requestId, request } = msg.params;
    if (request.method === "POST")
      posts.set(requestId, { url: request.url.replace(base, "") });
  }
  if (msg.method === "Network.responseReceived") {
    const post = posts.get(msg.params.requestId);
    if (post) post.status = msg.params.response.status;
  }
  if (msg.method === "Network.loadingFinished") {
    const post = posts.get(msg.params.requestId);
    if (post)
      send("Network.getResponseBody", { requestId: msg.params.requestId }).then(
        (r) => (post.body = (r.result?.body ?? "").slice(0, 200)),
      );
  }
  if (msg.method === "Runtime.exceptionThrown")
    consoleErrors.push(msg.params.exceptionDetails.text);
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error")
    consoleErrors.push(
      msg.params.args
        .map((a) => a.value ?? a.description)
        .join(" ")
        .slice(0, 200),
    );
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const id = ++seq;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expr) =>
  (
    await send("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    })
  ).result?.result?.value;

// Every form POST the page makes, with the ActionResult it got back — so a
// failing click shows what the server answered (e.g. 401 UNAUTHORIZED).
/** @type {Map<string, { url: string, status?: number, body?: string }>} */
const posts = new Map();

// The server runs on the faked clock ui-setup.mjs pinned (term start + 30 d),
// the browser on the real one. Auth.js re-issues the session cookie on every
// authenticated response with `Expires = server now + 30 d`; once the real date
// is past that (about two months into a term), the browser treats the fresh
// cookie as already expired, drops the session after the first page load, and
// every action returns 401 UNAUTHORIZED. Chromium's cookie clock cannot be
// faked and CDP hides Set-Cookie from Fetch, so each response from the app is
// paused and the forged cookie put back before the page sees the response.
// (This would also undo a sign-out — nothing here signs out.)
const clockOffset =
  Number(
    fs.readFileSync(path.join(MEASURE_DIR, "clock-offset"), "utf8").trim(),
  ) || 0;
const setSessionCookie = () =>
  send("Network.setCookie", {
    name: "authjs.session-token",
    value: cookie,
    domain: "127.0.0.1",
    path: "/",
  });
async function onPaused(p) {
  if (p.responseStatusCode === undefined) {
    send("Fetch.continueRequest", { requestId: p.requestId });
    return;
  }
  await setSessionCookie();
  send("Fetch.continueResponse", { requestId: p.requestId });
}

await send("Runtime.enable");
await send("Network.enable");
if (clockOffset)
  await send("Fetch.enable", {
    patterns: [{ urlPattern: `${base}/*`, requestStage: "Response" }],
  });
await setSessionCookie();
await send("Page.navigate", { url: `${base}/` });
await sleep(4000); // SSR + hydration

const TITLE = "UI 확인용 세미나";
const rowText = () =>
  evaluate(
    `(() => { const el = [...document.querySelectorAll(".activity-row")].find((n) => n.textContent.includes(${JSON.stringify(TITLE)})); return el ? el.textContent.replace(/\\s+/g, " ").trim() : null; })()`,
  );
const clickInRow = (label) =>
  evaluate(
    `(() => { const el = [...document.querySelectorAll(".activity-row")].find((n) => n.textContent.includes(${JSON.stringify(TITLE)})); const b = el && [...el.querySelectorAll("button")].find((x) => x.textContent.includes(${JSON.stringify(label)})); if (!b) return "no-button:" + (el ? [...el.querySelectorAll("button")].map((x) => x.textContent.trim()).join("|") : "no-row"); b.click(); return "clicked"; })()`,
  );
const notices = () =>
  evaluate(
    `[...document.querySelectorAll('[role=status],[role=alert],.field-error,.p-field__error')].map((n) => n.textContent.trim()).filter(Boolean).join(" / ")`,
  );

const out = {};
out.before = await rowText();
out.clickApply = await clickInRow("참여 신청");
await sleep(2500);
out.afterApply = await rowText();
out.noticeApply = await notices();
out.clickCancel = await clickInRow("신청 취소");
await sleep(2500);
out.afterCancel = await rowText();
out.noticeCancel = await notices();

// profile panel: open, bad phone, then a bare 010XXXXXXXX
await evaluate(
  `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("내 정보"))?.click()`,
);
await sleep(500);
const submitPhone = async (value) => {
  await evaluate(
    `(() => { const i = document.querySelector("#dashboard-phone"); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event("input", { bubbles: true })); [...document.querySelectorAll("button")].find((b) => b.textContent.includes("정보 저장")).click(); })()`,
  );
  await sleep(2500);
  return {
    notices: await notices(),
    fieldValue: await evaluate(
      `document.querySelector("#dashboard-phone")?.value`,
    ),
  };
};
out.profileBad = await submitPhone("12");
out.profileBare = await submitPhone("01012341234");

// seminar apply: the form starts with the requester (C, 이참가) as presenter.
// Its sections are <section> + h2 "§n 제목" since the paper redesign (UI
// stage 2); the heading must read exactly "발표자" once the § number is cut.
await send("Page.navigate", { url: `${base}/seminar/apply` });
await sleep(4000);
// The hidden field was renamed `speakerIds` → `presenterIds` on 2026-12-01 when
// the form gained invited speakers (SpeakerFields.svelte); a --ref server older
// than that still renders the old name, so either is read. Its value must be
// exactly the requester's member id.
out.applyPresenters = await evaluate(
  `(document.querySelector('input[name="presenterIds"]') ?? document.querySelector('input[name="speakerIds"]'))?.value ?? null`,
);
out.requesterId = (await memberIdOf("c@snu.ac.kr")) ?? null;
out.applyPresenterShown = await evaluate(
  `[...document.querySelectorAll("form section")].some((n) => n.querySelector("h2")?.textContent.replace(/^\\s*§\\d+/, "").trim() === "발표자" && n.textContent.includes("이참가"))`,
);
out.consoleErrors = consoleErrors;
out.posts = [...posts.values()];
console.log(JSON.stringify(out, null, 2));
ws.close();
chrome.kill();
await sleep(500);
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
await setClock(null); // ui-setup.mjs pinned it
if (
  out.consoleErrors.length ||
  !String(out.afterApply).includes("신청됨") ||
  out.clickCancel !== "clicked" ||
  !String(out.afterCancel).includes("참여 신청") ||
  !out.profileBad.notices.includes("010-XXXX-XXXX") ||
  out.profileBare.fieldValue !== "010-1234-1234" ||
  !out.requesterId ||
  out.applyPresenters !== out.requesterId ||
  !out.applyPresenterShown
)
  process.exitCode = 1;
