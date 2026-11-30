import { beforeEach, describe, expect, it, vi } from "vitest";

const testEnv = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock("$env/dynamic/private", () => ({ env: testEnv }));
vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);

import { __putRawDoc, __reset } from "$lib/server/data/store-memory";
import { _resetDataLayerForTests, mutate } from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { newId } from "$lib/server/core/id";
import { nowKstIso } from "$lib/server/core/time";
import { currentTerm } from "$lib/server/core/semester";
import {
  getPublicExecutiveHistory,
  getPublicExecutives,
  getPublicMembers,
  getPublicSeminar,
} from "./archive";

/**
 * BE-64: the public-response audit. No public payload may ever contain a
 * PII or operational key — this suite serializes every public read over a
 * fully-populated fixture and asserts the forbidden keys are absent.
 *
 * The archive lists (seminars, studies, calendar, gallery, projects) are not
 * read here: guests get them from the archive layout's snapshot, and
 * `routes/(public)/archive/snapshot.test.ts` audits that path (audit LB16-5).
 */

const FORBIDDEN_KEYS = [
  "email",
  "phone",
  "studentId",
  "background",
  "mailPrefs",
  "isAdmin",
  "withdrawal",
  "privateInfoId",
  "attendeeIds",
  "applicantIds",
  "pendingParticipantIds",
  "pendingTransfer",
  "transferHistory",
  "attendCode",
  "pathId",
  "sourceRequestId",
  "alumniRevoked",
];

function forbiddenKeysIn(value: unknown): string[] {
  const json = JSON.stringify(value);
  return FORBIDDEN_KEYS.filter((k) => json.includes(`"${k}"`));
}

async function seedFixture() {
  const term = currentTerm();
  await mutate("members", () => [
    {
      id: "m1",
      name: "김수학",
      department: "수리과학부",
      joinedAt: "2024-03-01",
      status: "regular" as const,
      statusChangedAt: nowKstIso(),
      withdrawal: null,
      isAlumni: true,
      alumniRevoked: false,
      roles: [
        { term, title: "기획부장" },
        { term, title: "회장" },
        { term: "23-1", title: "부회장" },
      ],
      isAdmin: true,
      publicContact: "snumps0@gmail.com",
      alumniRevocationReason: null,
      project: { title: "정수론 시각화", url: "https://example.com" },
      legacyMemberId: null,
      sourceRequestId: "src-1",
    },
    {
      id: "m2",
      name: "이탈퇴",
      department: "수리과학부",
      joinedAt: "2023-03-01",
      status: "withdrawn" as const,
      statusChangedAt: nowKstIso(),
      withdrawal: {
        requestedAt: nowKstIso(),
        previousStatus: "regular" as const,
        holdBy: null,
        holdAt: null,
      },
      isAlumni: true,
      alumniRevoked: false,
      roles: [],
      isAdmin: false,
      publicContact: null,
      alumniRevocationReason: null,
      project: { title: "숨겨야 함" },
      legacyMemberId: null,
      sourceRequestId: null,
    },
  ]);
  await mutate("private-info", () => [
    {
      id: newId(),
      memberId: "m1",
      email: "secret@snu.ac.kr",
      phone: "010-0000-0000",
      studentId: "2020-00000",
      background: "비밀",
      mailPrefs: { announcements: true },
      hidePublicPhone: false,
      sourceRequestId: null,
    },
  ]);
  await mutate("seminars", () => [
    {
      id: "sem1",
      title: "위상수학",
      semester: "26-2",
      note: "비고",
      description: "공개 상세의 개요",
      presenterIds: ["m1"],
      externalSpeakers: [],
      presenterEmails: {},
      materials: ["seminars/sem1/a.pdf"],
      photos: ["seminars/sem1/p.png"],
      posterKey: "",
      preferredTiming: "",
      publicationStatus: "published",
      kind: "regular",
      durationMinutes: 90,
      prerequisites: "선형대수",
      announce: true,
      schedule: null,
      announcedAt: null,
      semesterPinned: false,
      videos: [],
      activityId: "act1",
      sourceRequestId: "req1",
    },
  ]);
  await mutate("studies", () => [
    {
      id: "st1",
      title: "해석학",
      semester: "26-2",
      textbook: "",
      description: "",
      note: "",
      organizerIds: ["m1"],
      participantIds: ["m1", "m2"],
      pendingParticipantIds: ["hidden"],
      pendingTransfer: { toMemberId: "x", requestedAt: nowKstIso() },
      schedule: [],
      transferHistory: [],
      photos: ["studies/st1/p.png"],
      status: "ongoing" as const,
      sourceRequestId: null,
    },
  ]);
  await mutate("activities", () => [
    {
      id: "act1",
      title: "위상수학 세미나",
      date: { start: nowKstIso(), end: null },
      type: "세미나" as const,
      attendeeIds: ["m1", "m2"],
      studyId: null,
      sourceRequestId: null,
    },
  ]);
  await mutate("gallery-dinner", () => [
    {
      id: "g1",
      year: "2026",
      photos: ["gallery/g1/d.png"],
      activityId: "act1",
    },
  ]);
}

beforeEach(async () => {
  __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  for (const t of [
    "members",
    "private-info",
    "seminars",
    "studies",
    "activities",
    "gallery-dinner",
  ]) {
    await invalidateCache(`table_${t}`);
  }
  await seedFixture();
});

describe("public payloads carry no PII or operational fields (BE-64)", () => {
  it("audits every public read against the forbidden-key list", async () => {
    const payloads: Record<string, unknown> = {
      members: await getPublicMembers(),
      executives: await getPublicExecutives(),
      executiveHistory: await getPublicExecutiveHistory(),
      seminar: await getPublicSeminar("sem1"),
    };
    for (const [name, payload] of Object.entries(payloads)) {
      expect(forbiddenKeysIn(payload), `leak in ${name}`).toEqual([]);
    }
  });

  it("excludes withdrawn members from the roster", async () => {
    const roster = await getPublicMembers();
    expect(roster.map((m) => m.name)).toEqual(["김수학"]);
  });

  it("auto-publishes the current-term executive's private-info phone as contact", async () => {
    const [latest] = await getPublicExecutives();
    expect(latest.holders[0]).toMatchObject({
      name: "김수학",
      title: "회장",
      contact: "010-0000-0000", // 현재 학기 회장/부회장 전화 자동 공개
    });
  });

  it("publishes a bare-digit archived phone in the hyphenated form", async () => {
    await mutate("private-info", (rows) =>
      rows.map((p) =>
        p.memberId === "m1" ? { ...p, phone: "01012345678" } : p,
      ),
    );
    const [latest] = await getPublicExecutives();
    expect(latest.holders[0].contact).toBe("010-1234-5678");
  });

  it("suppresses the phone when the executive opted out (hidePublicPhone)", async () => {
    await mutate("private-info", (rows) =>
      rows.map((p) =>
        p.memberId === "m1" ? { ...p, hidePublicPhone: true } : p,
      ),
    );
    const [latest] = await getPublicExecutives();
    expect(latest.holders[0].contact).toBeNull();
  });

  it("keeps only 회장/부회장 and drops other roles from the public roster", async () => {
    const [latest] = await getPublicExecutives();
    expect(latest.holders.map((h) => h.title)).not.toContain("기획부장");
    expect(
      latest.holders.every((h) => ["회장", "부회장"].includes(h.title)),
    ).toBe(true);
  });

  it("never exposes a phone for a past-term executive", async () => {
    // m1은 현재 학기 회장이자 23-1 부회장(실이력) — 과거 학기 섹션엔 연락처 없음.
    const board = await getPublicExecutives();
    const past = board.find((t) => t.term === "23-1");
    expect(past?.holders.every((h) => h.contact === null)).toBe(true);
  });

  // 기본값은 앱 경로다 — 버킷이 비공개이므로 그것만이 유효한 링크다(C-22).
  it("resolves asset keys to guarded app paths, never raw keys alone", async () => {
    const seminar = await getPublicSeminar("sem1");
    expect(seminar!.materials[0]).toBe("/media/seminars/sem1/a.pdf");
  });

  // #7 / #12 — the detail page borrowed these from the request (or had none).
  it("carries the seminar's own prerequisites and duration", async () => {
    const seminar = await getPublicSeminar("sem1");
    expect(seminar).toMatchObject({
      prerequisites: "선형대수",
      duration: "90분",
    });
  });

  // W-8: with no CDN the payload must carry nothing usable — and nothing that
  // looks usable either, or the consumer's `{#if url}` guard renders a broken
  // image instead of its placeholder. (직접 CDN 모드에서만 해당한다.)
  it("emits empty strings, not raw keys, when direct mode has no CDN", async () => {
    testEnv.ASSETS_ACCESS = "public";
    delete testEnv.ASSETS_CDN_URL;

    const seminar = await getPublicSeminar("sem1");
    expect(seminar!.materials[0]).toBe("");

    delete testEnv.ASSETS_ACCESS;
  });
});

// Migrated seminars name presenters by their legacy id. The name map was
// built from the de-duplicated roster, which drops a legacy row once its
// person re-joins — so a returning member's seminar showed "Unknown" on the
// detail page while the archive list, resolving through the directory index,
// showed the name (audit LB16-4). The list half lives with the layout that
// renders it (`routes/(public)/archive/snapshot.test.ts`).
describe("presenters who re-joined", () => {
  it("are named by their current row on the detail page", async () => {
    await invalidateCache("table_legacy-members");
    __putRawDoc("table", "legacy-members", {
      schemaVersion: 1,
      rows: [
        {
          id: "L1",
          name: "옛이름",
          department: "수리과학부",
          joinedAt: "2019-03-01",
          status: "regular",
          statusChangedAt: nowKstIso(),
          withdrawal: null,
          isAlumni: true,
          alumniRevoked: false,
          roles: [],
          isAdmin: false,
          publicContact: null,
          alumniRevocationReason: null,
          project: null,
          legacyMemberId: null,
          sourceRequestId: null,
        },
      ],
    });
    await mutate("members", (rows) =>
      rows.map((m) => (m.id === "m1" ? { ...m, legacyMemberId: "L1" } : m)),
    );
    await mutate("seminars", (rows) =>
      rows.map((s) => ({ ...s, presenterIds: ["L1"] })),
    );

    expect((await getPublicSeminar("sem1"))?.speakers.members).toEqual([
      "김수학",
    ]);
  });
});
