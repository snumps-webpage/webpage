import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const testEnv = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock("$env/dynamic/private", () => ({ env: testEnv }));
vi.mock(
  "$lib/server/data/store",
  () => import("$lib/server/data/store-memory"),
);
vi.mock("$lib/server/mail/dispatch", () => ({
  emitMailEvent: async () => true,
}));

import { __putRawDoc, __reset, __sql } from "$lib/server/data/store-memory";
import { _resetDataLayerForTests, getTable } from "$lib/server/data/tables";
import { invalidateCache } from "$lib/server/cache";
import { expectTablesValid } from "$lib/server/data/expect-tables-valid";
import { toKstIso } from "$lib/server/core/time";
import {
  approveSeminar,
  submitSeminarRequest,
} from "$lib/server/services/seminar-requests";
import {
  cancelSeminar,
  publishSeminar,
  scheduleSeminar,
} from "$lib/server/services/seminars";
import {
  getManagedSeminars,
  hasPresenterEvents,
  savePresenterAttendance,
} from "$lib/server/services/events";
import { searchSpeakers } from "$lib/server/services/speakers";

/**
 * 외부 연사 (docs/specs/2026-11-30-external-speakers-design.md).
 * 승인 flow가 명단(speakers)을 채우고, 외부 연사만 있는 세미나는 신청자가
 * 관리한다 — TS(presentsEvent)와 SQL(app_seminar_managed_by)이 같은 규칙.
 */

const HOUR = 60 * 60 * 1000;
const at = (offsetMs: number) => toKstIso(new Date(Date.now() + offsetMs));
const NOW = "2026-11-30T10:00:00+09:00";

const HONG = {
  speakerId: null,
  name: "홍길동",
  affiliation: "KAIST",
  bio: "대수기하 연구",
  email: "hong@kaist.ac.kr",
};

const request = (over: Partial<Parameters<typeof submitSeminarRequest>[0]>) =>
  submitSeminarRequest({
    title: "초청 세미나",
    description: "설명",
    prerequisites: "",
    duration: "60분",
    preferredTiming: "",
    presenterIds: [],
    attachment: "",
    requesterId: "req",
    ...over,
  });

async function publishedExternalOnly(startOffsetMs = 24 * HOUR) {
  const r = await request({ externalSpeakers: [HONG] });
  await approveSeminar(r.id);
  const [seminar] = await getTable("seminars");
  await scheduleSeminar(seminar.id, {
    startsAt: at(startOffsetMs),
    startTime: null,
    endsAt: null,
    location: "27동",
  });
  const out = await publishSeminar(seminar.id);
  return { seminarId: seminar.id, eventId: out.eventId! };
}

beforeEach(async () => {
  __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  for (const t of [
    "seminars",
    "seminar-requests",
    "speakers",
    "events",
    "activities",
  ])
    await invalidateCache(`table_${t}`);
});

describe("approval registers invited speakers (D-000285)", () => {
  afterEach(expectTablesValid);

  it("adds a new speaker and stamps its id on the seminar's copy", async () => {
    const r = await request({
      presenterIds: ["m1"],
      presenterEmails: { m1: "kim@snu.ac.kr" },
      externalSpeakers: [HONG],
    });
    await approveSeminar(r.id);

    const [speaker] = await getTable("speakers");
    expect(speaker).toMatchObject({
      name: "홍길동",
      affiliation: "KAIST",
      bio: "대수기하 연구",
      email: "hong@kaist.ac.kr",
    });
    const [seminar] = await getTable("seminars");
    expect(seminar.externalSpeakers).toEqual([
      { ...HONG, speakerId: speaker.id },
    ]);
    expect(seminar.presenterEmails).toEqual({ m1: "kim@snu.ac.kr" });
  });

  it("fills a listed speaker's blank email and bio from the list, and updates the list", async () => {
    await approveSeminar((await request({ externalSpeakers: [HONG] })).id);
    const [listed] = await getTable("speakers");

    const again = await request({
      title: "두 번째 초청",
      externalSpeakers: [
        {
          speakerId: listed.id,
          name: "홍길동",
          affiliation: "KAIST 교수",
          bio: "",
          email: "",
        },
      ],
    });
    await approveSeminar(again.id);

    const speakers = await getTable("speakers");
    expect(speakers).toHaveLength(1);
    expect(speakers[0]).toMatchObject({
      id: listed.id,
      affiliation: "KAIST 교수",
      email: "hong@kaist.ac.kr",
      bio: "대수기하 연구",
    });
    const second = (await getTable("seminars")).find(
      (s) => s.title === "두 번째 초청",
    )!;
    expect(second.externalSpeakers[0]).toMatchObject({
      speakerId: listed.id,
      email: "hong@kaist.ac.kr",
      bio: "대수기하 연구",
    });
  });

  it("search answers names and affiliations only", async () => {
    await approveSeminar((await request({ externalSpeakers: [HONG] })).id);
    const hits = await searchSpeakers("kaist");
    expect(hits).toEqual([
      { id: expect.any(String), name: "홍길동", detail: "KAIST" },
    ]);
    expect(JSON.stringify(hits)).not.toContain("hong@kaist.ac.kr");
  });
});

describe("an invited-speakers-only seminar is managed by its requester (D-000278)", () => {
  it("lists it on the requester's attendance page and nav", async () => {
    const { eventId } = await publishedExternalOnly();

    expect(await hasPresenterEvents("req")).toBe(true);
    expect((await getManagedSeminars("req")).map((s) => s.id)).toEqual([
      eventId,
    ]);
    expect(await hasPresenterEvents("someone-else")).toBe(false);
  });

  it("lets the requester save attendance and refuses anyone else", async () => {
    const { eventId } = await publishedExternalOnly();

    await expect(
      savePresenterAttendance(eventId, "req", []),
    ).resolves.toBeUndefined();
    await expect(
      savePresenterAttendance(eventId, "someone-else", []),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets the requester cancel before it starts, and nobody else", async () => {
    const { seminarId } = await publishedExternalOnly();

    await expect(
      cancelSeminar(seminarId, { memberId: "someone-else", isAdmin: false }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { seminar } = await cancelSeminar(seminarId, {
      memberId: "req",
      isAdmin: false,
    });
    expect(seminar.publicationStatus).toBe("cancelled");
  });

  it("a member presenter, when there is one, manages instead of the requester", async () => {
    const r = await request({ presenterIds: ["m1"], externalSpeakers: [HONG] });
    await approveSeminar(r.id);
    const [seminar] = await getTable("seminars");
    await scheduleSeminar(seminar.id, {
      startsAt: at(24 * HOUR),
      startTime: null,
      endsAt: null,
      location: "27동",
    });
    const { eventId } = await publishSeminar(seminar.id);

    await expect(
      savePresenterAttendance(eventId!, "req", []),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      savePresenterAttendance(eventId!, "m1", []),
    ).resolves.toBeUndefined();
  });
});

describe("migration 20261201000000 backfill", () => {
  const legacy = (externalPresenters: string) => ({
    id: "old",
    title: "이주 세미나",
    semester: "24-2",
    note: "",
    presenterIds: [],
    externalPresenters,
  });

  it("moves the free text verbatim into one invited speaker, and is idempotent", async () => {
    await __putRawDoc("table", "seminars", {
      schemaVersion: 1,
      rows: [legacy("김철수, 이영희"), { ...legacy(""), id: "empty" }],
    });

    await __sql("select app_backfill_external_speakers()");
    await __sql("select app_backfill_external_speakers()");

    const [{ doc }] = await __sql<{ doc: { rows: Record<string, unknown>[] } }>(
      "select doc from app_tables where name = 'seminars'",
    );
    expect(doc.rows[0]).toMatchObject({
      externalSpeakers: [
        {
          speakerId: null,
          name: "김철수, 이영희",
          affiliation: "",
          bio: "",
          email: "",
        },
      ],
      presenterEmails: {},
      // 승격 전 이전 코드가 계속 읽을 수 있게 남긴다
      externalPresenters: "김철수, 이영희",
    });
    expect(doc.rows[1]).toMatchObject({
      externalSpeakers: [],
      presenterEmails: {},
    });
  });

  it("does not let a manager rule match on a blank member id", async () => {
    const [{ v }] = await __sql<{ v: boolean }>(
      `select app_seminar_managed_by('{"presenterIds": []}'::jsonb, '') as v`,
    );
    expect(v).toBe(false);
    expect(NOW).toBeTruthy();
  });
});
