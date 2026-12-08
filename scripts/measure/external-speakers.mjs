// 외부 연사 (docs/specs/2026-11-30-external-speakers-design.md) — 실측.
// Usage: BASE=http://127.0.0.1:5199 node scripts/measure/external-speakers.mjs
// 수정본 전용이다(대조 서버에는 이 기능이 없다). 서버 저장소를 초기화한다.
import {
  BASE,
  action,
  adminQueue,
  check,
  get,
  probeSeed,
  session,
  setClock,
  summary,
  table,
  ANCHOR,
  at,
  memberIdOf,
} from "./lib.mjs";

const email = {
  admin: "admin@snu.ac.kr",
  host: "host@snu.ac.kr",
  other: "other@snu.ac.kr",
  guest: "guest@snu.ac.kr",
};
const admin = await session(email.admin, "관리자 / 학부생 / 수리과학부");
const HOST = await session(email.host, "주최자 / 학부생 / 수리과학부");
const OTHER = await session(email.other, "다른회원 / 학부생 / 통계학과");
const GUEST = await session(email.guest, "참가자 / 대학원생 / 물리천문학부");

async function signupAndApprove(cookie, addr, phone) {
  await action(
    "/signup",
    null,
    { phone, studentId: "2020-12345", background: "", agreement: "on" },
    cookie,
  );
  const q = await adminQueue("applications", admin);
  const item = (q.items ?? []).find((i) => i.email === addr);
  await action("/admin", "approve", { id: item?.id ?? "" }, admin);
}

/** 신청 폼과 같은 필드 이름으로 보낸다 (domain/speakers.ts). */
function speakerFields({ presenterIds = [], emails = {}, externals = [] }) {
  const fields = {
    presenterIds: presenterIds.join(","),
    externalSpeakerId: externals.map((s) => s.speakerId ?? ""),
    externalSpeakerName: externals.map((s) => s.name),
    externalSpeakerAffiliation: externals.map((s) => s.affiliation ?? ""),
    externalSpeakerBio: externals.map((s) => s.bio ?? ""),
    externalSpeakerEmail: externals.map((s) => s.email ?? ""),
  };
  for (const [id, value] of Object.entries(emails))
    fields[`presenterEmail:${id}`] = value;
  return fields;
}

const HONG = {
  name: "홍초청",
  affiliation: "KAIST 수리과학과 교수",
  bio: "대수기하를 연구한다.",
  email: "hong-invited@example.org",
};

// ---------------------------------------------------------------- setup
await probeSeed({ op: "reset" });
await setClock(ANCHOR);
await signupAndApprove(HOST, email.host, "01011110000");
await signupAndApprove(OTHER, email.other, "01022220000");
await signupAndApprove(GUEST, email.guest, "01033330000");
const idHost = await memberIdOf(email.host);
const idOther = await memberIdOf(email.other);
check("X setup: members approved", !!idHost && !!idOther);

// ---------------------------------------------------------------- X1 form load
{
  const r = await get("/seminar/apply", HOST);
  check("X1 apply page renders", r.status === 200, String(r.status));
  check(
    "X1 apply page carries no other member's name (no roster)",
    !r.text.includes("다른회원"),
  );
  check(
    "X1 requester's own login email is prefilled",
    r.text.includes(email.host),
  );
}

// ---------------------------------------------------------------- X2 search API
{
  const anon = await fetch(`${BASE}/api/people/search?kind=member&q=다른`);
  check("X2 search refuses a guest", anon.status === 403, String(anon.status));
  const res = await fetch(`${BASE}/api/people/search?kind=member&q=다른`, {
    headers: { cookie: HOST },
  });
  const body = await res.json();
  check(
    "X2 member search finds by name, id·name·department only",
    res.status === 200 &&
      body.items?.length === 1 &&
      body.items[0].id === idOther &&
      Object.keys(body.items[0]).sort().join() === "detail,id,name",
    JSON.stringify(body).slice(0, 160),
  );
  check(
    "X2 search answers no-store",
    (res.headers.get("cache-control") ?? "").includes("no-store"),
  );
  const bad = await fetch(`${BASE}/api/people/search?kind=x&q=a`, {
    headers: { cookie: HOST },
  });
  check("X2 bad kind refused", bad.status === 400, String(bad.status));
}

// ---------------------------------------------------------------- X3 invited-only request
const TITLE = "X 초청 세미나";
{
  const refused = await action(
    "/seminar/apply",
    null,
    {
      kind: "irregular",
      title: "X 연사 없음",
      description: "설명",
      duration: "60분",
      ...speakerFields({}),
    },
    HOST,
  );
  check(
    "X3 a request with no speaker is refused on presenterIds",
    refused.type === "failure" && !!refused.data?.issues?.presenterIds,
    JSON.stringify(refused).slice(0, 160),
  );
  const ghost = await action(
    "/seminar/apply",
    null,
    {
      kind: "irregular",
      title: "X 없는 회원",
      description: "설명",
      duration: "60분",
      ...speakerFields({ presenterIds: ["nobody"] }),
    },
    HOST,
  );
  check(
    "X3 a non-member presenter id is refused",
    ghost.type === "failure" || ghost.httpStatus >= 400,
    JSON.stringify(ghost).slice(0, 160),
  );
  const ok = await action(
    "/seminar/apply",
    null,
    {
      kind: "irregular",
      title: TITLE,
      description: "초청 강연",
      prerequisites: "선형대수",
      duration: "90분",
      ...speakerFields({ externals: [HONG] }),
    },
    HOST,
  );
  check(
    "X3 invited-only request accepted",
    ok.type === "success",
    JSON.stringify(ok).slice(0, 160),
  );
  const req = (await table("seminar-requests")).find((r) => r.title === TITLE);
  check(
    "X3 request stores the invited speaker, no member presenter",
    req?.presenterIds?.length === 0 &&
      req?.externalSpeakers?.[0]?.name === HONG.name,
  );
}

// ---------------------------------------------------------------- X4 admin review & approval
let seminarId = "";
{
  const q = await adminQueue("seminar-requests", admin);
  const item = (q.items ?? []).find((i) => i.title === TITLE);
  check(
    "X4 review queue shows the invited speaker line and contact",
    item?.speakerLine === `${HONG.name} (${HONG.affiliation}, 초청)` &&
      item?.contacts?.[0]?.email === HONG.email,
    JSON.stringify(item ?? {}).slice(0, 200),
  );
  const approved = await action(
    "/admin",
    "approveSeminar",
    { id: item?.id ?? "" },
    admin,
  );
  check(
    "X4 approve ok",
    approved.type === "success",
    JSON.stringify(approved).slice(0, 160),
  );
  const speakers = await table("speakers");
  const seminar = (await table("seminars")).find((s) => s.title === TITLE);
  seminarId = seminar?.id ?? "";
  check(
    "X4 approval registers the invited speaker in the list",
    speakers.length === 1 &&
      speakers[0].name === HONG.name &&
      speakers[0].email === HONG.email,
  );
  check(
    "X4 seminar copy carries the list id and no legacy free-text key",
    seminar?.externalSpeakers?.[0]?.speakerId === speakers[0]?.id &&
      !("externalPresenters" in (seminar ?? {})),
  );
  const speakerSearch = await fetch(
    `${BASE}/api/people/search?kind=speaker&q=kaist`,
    {
      headers: { cookie: OTHER },
    },
  );
  const text = await speakerSearch.text();
  check(
    "X4 speaker search shows name and affiliation, never the email",
    text.includes(HONG.name) && !text.includes(HONG.email),
  );
  const page = await get("/admin/speakers", admin);
  check(
    "X4 /admin/speakers lists the speaker",
    page.status === 200 && page.text.includes(HONG.name),
    String(page.status),
  );
}

// ---------------------------------------------------------------- X5 publish → manage by requester
let eventId = "";
{
  await action(
    "/admin/seminars",
    "scheduleSeminar",
    {
      seminarId,
      startsAtLocal: at(3),
      endsAtLocal: "",
      location: "상산관 301호",
    },
    admin,
  );
  const pub = await action(
    "/admin/seminars",
    "publishSeminar",
    { seminarId },
    admin,
  );
  check(
    "X5 publish ok",
    pub.type === "success",
    JSON.stringify(pub).slice(0, 160),
  );
  const s = (await table("seminars")).find((x) => x.id === seminarId);
  const event = (await table("events")).find(
    (e) => e.activityId === s?.activityId,
  );
  eventId = event?.id ?? "";
  check(
    "X5 event created with no member presenter",
    !!event && event.presenterIds.length === 0,
  );

  const hostPage = await get("/events/manage", HOST);
  check(
    "X5 requester sees the seminar on the attendance page",
    hostPage.status === 200 && hostPage.text.includes(TITLE),
  );
  const nav = await get("/", HOST);
  check(
    "X5 requester's nav shows the attendance link",
    nav.text.includes("/events/manage"),
  );
  const otherPage = await get("/events/manage", OTHER);
  check("X5 another member does not see it", !otherPage.text.includes(TITLE));

  await action("/", "applyActivity", { eventId }, GUEST);
  const idGuest = await memberIdOf(email.guest);
  const saved = await action(
    "/events/manage",
    "saveAttendance",
    { eventId, attendeeIds: [idGuest] },
    HOST,
  );
  check(
    "X5 requester saves attendance",
    saved.type === "success",
    JSON.stringify(saved).slice(0, 160),
  );
  const forbidden = await action(
    "/events/manage",
    "saveAttendance",
    { eventId, attendeeIds: [] },
    OTHER,
  );
  check(
    "X5 another member cannot save attendance",
    forbidden.type !== "success",
    JSON.stringify(forbidden).slice(0, 160),
  );
  const act = (await table("activities")).find((a) => a.id === s?.activityId);
  check(
    "X5 attendance credited the attendee, not the requester",
    act?.attendeeIds?.includes(idGuest) && !act?.attendeeIds?.includes(idHost),
  );
}

// ---------------------------------------------------------------- X6 display
{
  const line = `${HONG.name} (${HONG.affiliation}, 초청)`;
  const list = await get("/archive/seminars");
  check(
    "X6 archive list shows the invited speaker line",
    list.text.includes(line),
  );
  const detail = await get(`/archive/seminars/${seminarId}`);
  check(
    "X6 archive detail shows the line and the bio",
    detail.text.includes(line) && detail.text.includes(HONG.bio),
  );
  check(
    "X6 no contact email on public pages",
    !list.text.includes(HONG.email) && !detail.text.includes(HONG.email),
  );
  const ev = (await table("events")).find((e) => e.id === eventId);
  const attend = await get(`/events/${ev?.pathId}/${ev?.attendCode}`, GUEST);
  check(
    "X6 attendance page shows the invited speaker",
    attend.status === 200 && attend.text.includes(HONG.name),
    String(attend.status),
  );
  check(
    "X6 attendance page carries no contact email",
    !attend.text.includes(HONG.email),
  );
  const adminPage = await get("/admin/seminars", admin);
  check(
    "X6 admin board shows line and contact",
    adminPage.text.includes(line) && adminPage.text.includes(HONG.email),
  );
  const notice = await get("/archive/problems");
  check(
    "X6 an archive page without a list still renders",
    notice.status === 200,
  );
  check(
    "X6 that page no longer carries the seminar list",
    !notice.text.includes(TITLE),
  );
}

// ---------------------------------------------------------------- X7 admin edit to zero members
{
  const editRes = await action(
    "/admin/seminars",
    "update",
    {
      id: seminarId,
      title: TITLE,
      semester:
        (await table("seminars")).find((s) => s.id === seminarId)?.semester ??
        "",
      description: "초청 강연",
      kind: "irregular",
      durationMinutes: "",
      prerequisites: "선형대수",
      speakersSent: "1",
      ...speakerFields({
        presenterIds: [idOther],
        emails: { [idOther]: "other-contact@example.org" },
        externals: [{ ...HONG, speakerId: (await table("speakers"))[0].id }],
      }),
    },
    admin,
  );
  check(
    "X7 admin adds a member presenter with email",
    editRes.type === "success",
    JSON.stringify(editRes).slice(0, 160),
  );
  let s = (await table("seminars")).find((x) => x.id === seminarId);
  check(
    "X7 member presenter and email stored",
    s?.presenterIds?.join() === idOther &&
      s?.presenterEmails?.[idOther] === "other-contact@example.org",
  );
  const back = await action(
    "/admin/seminars",
    "update",
    {
      id: seminarId,
      title: TITLE,
      semester: s?.semester ?? "",
      description: "초청 강연",
      kind: "irregular",
      durationMinutes: "",
      prerequisites: "선형대수",
      speakersSent: "1",
      ...speakerFields({
        externals: [{ ...HONG, speakerId: (await table("speakers"))[0].id }],
      }),
    },
    admin,
  );
  s = (await table("seminars")).find((x) => x.id === seminarId);
  check(
    "X7 admin can remove every member presenter (was impossible before)",
    back.type === "success" &&
      s?.presenterIds?.length === 0 &&
      Object.keys(s?.presenterEmails ?? {}).length === 0,
    JSON.stringify(back).slice(0, 160),
  );
  const ev = (await table("events")).find((e) => e.id === eventId);
  check(
    "X7 the event's presenter copy follows",
    ev?.presenterIds?.length === 0,
  );
}

// ---------------------------------------------------------------- X8 requester cancels
{
  const cancel = await action(
    "/events/manage",
    "cancelSeminar",
    { seminarId },
    HOST,
  );
  check(
    "X8 requester cancels before start",
    cancel.type === "success",
    JSON.stringify(cancel).slice(0, 160),
  );
  const s = (await table("seminars")).find((x) => x.id === seminarId);
  check("X8 seminar cancelled", s?.publicationStatus === "cancelled");
}

await setClock(null);
summary(`external speakers @ ${BASE}`);
