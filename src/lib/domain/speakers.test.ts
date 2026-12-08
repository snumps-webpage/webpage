import { describe, expect, it } from "vitest";
import {
  externalLabel,
  seminarManagerIds,
  speakerContacts,
  speakerDisplay,
  speakerLine,
  speakerSetFromFormData,
  speakerSetSchema,
  speakerShortLine,
} from "./speakers";

const HONG = {
  speakerId: null,
  name: "홍길동",
  affiliation: "KAIST 수리과학과 교수",
  bio: "대수기하",
  email: "hong@kaist.ac.kr",
};

describe("speakerSetSchema (D-000278)", () => {
  it("accepts invited speakers only", () => {
    const r = speakerSetSchema.safeParse({
      presenterIds: [],
      externalSpeakers: [HONG],
      presenterEmails: {},
    });
    expect(r.success).toBe(true);
  });

  it("refuses a seminar with no speaker at all", () => {
    const r = speakerSetSchema.safeParse({
      presenterIds: [],
      externalSpeakers: [],
      presenterEmails: {},
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["presenterIds"]);
  });

  it("keeps only the emails of picked members, and drops blank ones", () => {
    const r = speakerSetSchema.parse({
      presenterIds: ["m1", "m2"],
      externalSpeakers: [],
      presenterEmails: { m1: "kim@snu.ac.kr", m2: "", gone: "x@snu.ac.kr" },
    });
    expect(r.presenterEmails).toEqual({ m1: "kim@snu.ac.kr" });
  });

  it("refuses a malformed contact email", () => {
    const r = speakerSetSchema.safeParse({
      presenterIds: [],
      externalSpeakers: [{ ...HONG, email: "not-an-email" }],
      presenterEmails: {},
    });
    expect(r.success).toBe(false);
  });

  it("trims and bounds an invited speaker's fields", () => {
    const r = speakerSetSchema.safeParse({
      presenterIds: [],
      externalSpeakers: [{ ...HONG, name: "가".repeat(81) }],
      presenterEmails: {},
    });
    expect(r.success).toBe(false);
    expect(
      speakerSetSchema.parse({
        presenterIds: [],
        externalSpeakers: [{ ...HONG, name: "  홍길동 " }],
        presenterEmails: {},
      }).externalSpeakers[0].name,
    ).toBe("홍길동");
  });
});

describe("speakerSetFromFormData", () => {
  it("reads members, their emails and aligned invited-speaker rows", () => {
    const data = new FormData();
    data.set("presenterIds", " m1, m2 ,m1,, ");
    data.set("presenterEmail:m1", "kim@snu.ac.kr");
    for (const [id, name, aff, bio, email] of [
      ["sp1", "홍길동", "KAIST", "약력", ""],
      ["", "", "", "", ""], // an empty line the form left — dropped
      ["", "이초청", "", "", "lee@example.com"],
    ]) {
      data.append("externalSpeakerId", id);
      data.append("externalSpeakerName", name);
      data.append("externalSpeakerAffiliation", aff);
      data.append("externalSpeakerBio", bio);
      data.append("externalSpeakerEmail", email);
    }

    expect(speakerSetFromFormData(data)).toEqual({
      presenterIds: ["m1", "m2"],
      presenterEmails: { m1: "kim@snu.ac.kr" },
      externalSpeakers: [
        {
          speakerId: "sp1",
          name: "홍길동",
          affiliation: "KAIST",
          bio: "약력",
          email: "",
        },
        {
          speakerId: null,
          name: "이초청",
          affiliation: "",
          bio: "",
          email: "lee@example.com",
        },
      ],
    });
  });
});

describe("display", () => {
  const display = speakerDisplay(
    { presenterIds: ["m1", "x"], externalSpeakers: [HONG] },
    (id) => (id === "m1" ? "김회원" : undefined),
  );

  it("lists members first, then invited speakers with affiliation", () => {
    expect(speakerLine(display)).toBe(
      "김회원, 알 수 없음, 홍길동 (KAIST 수리과학과 교수, 초청)",
    );
  });

  it("marks an invited speaker without affiliation as invited only", () => {
    expect(externalLabel({ name: "이초청", affiliation: "" })).toBe(
      "이초청 (초청)",
    );
  });

  it("counts members and invited speakers together on the poster", () => {
    expect(speakerShortLine(display)).toBe("김회원 외 2명");
    expect(speakerShortLine({ members: [], externals: [] })).toBe("");
  });

  it("lists contacts only for speakers who gave an email", () => {
    expect(
      speakerContacts(
        {
          presenterIds: ["m1", "m2"],
          presenterEmails: { m1: "kim@snu.ac.kr" },
          externalSpeakers: [HONG, { ...HONG, name: "무연락", email: "" }],
        },
        (id) => ({ m1: "김회원", m2: "박회원" })[id],
      ),
    ).toEqual([
      { name: "김회원", email: "kim@snu.ac.kr" },
      { name: "홍길동", email: "hong@kaist.ac.kr" },
    ]);
  });
});

describe("seminarManagerIds (D-000278)", () => {
  it("is the member presenters when there are any", () => {
    expect(seminarManagerIds({ presenterIds: ["m1"] }, "req")).toEqual(["m1"]);
  });

  it("falls to the requester when only invited speakers present", () => {
    expect(seminarManagerIds({ presenterIds: [] }, "req")).toEqual(["req"]);
  });

  it("is nobody for an admin-made record with no member presenter", () => {
    expect(seminarManagerIds({ presenterIds: [] }, null)).toEqual([]);
  });
});
