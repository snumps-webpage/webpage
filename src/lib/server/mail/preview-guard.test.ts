import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A Vercel preview sends with the production Gmail account against the dev
 * database. Every message is rerouted to PREVIEW_MAIL_TO, or dropped when it
 * is unset; production sends stay untouched.
 */

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock("$env/dynamic/private", () => ({ env }));

import { dispatchEmail, dispatchRaw } from "./client";
import { rerouteRaw } from "./preview-guard";

const fetchSpy = vi.fn();
beforeEach(() => {
  for (const k of Object.keys(env)) delete env[k];
  fetchSpy.mockReset();
  fetchSpy.mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => vi.unstubAllGlobals());

const sentMessage = () => {
  const body = JSON.parse(fetchSpy.mock.calls[0][1].body as string);
  return Buffer.from(body.raw, "base64url").toString("utf8");
};

describe("dispatchEmail on a preview", () => {
  it("sends to the real recipients outside a preview", async () => {
    await dispatchEmail("t", ["a@snu.ac.kr"], "제목", "본문");
    expect(sentMessage()).toContain("To: a@snu.ac.kr");
  });

  it("reroutes every recipient to PREVIEW_MAIL_TO and says who they were", async () => {
    env.VERCEL_ENV = "preview";
    env.PREVIEW_MAIL_TO = "check@snu.ac.kr";

    await dispatchEmail("t", ["a@snu.ac.kr", "b@snu.ac.kr"], "제목", "본문", {
      bcc: true,
    });

    const msg = sentMessage();
    expect(msg).toContain("Bcc: check@snu.ac.kr");
    expect(msg).not.toMatch(/(To|Bcc):.*a@snu\.ac\.kr/);
    expect(msg).toContain("원래 수신자 2명: a@snu.ac.kr, b@snu.ac.kr");
    const subject = /Subject: =\?utf-8\?B\?([^?]+)\?=/.exec(msg)![1];
    expect(Buffer.from(subject, "base64").toString("utf8")).toBe(
      "[프리뷰] 제목",
    );
  });

  it("sends nothing on a preview without PREVIEW_MAIL_TO", async () => {
    env.VERCEL_ENV = "preview";
    await dispatchEmail("t", ["a@snu.ac.kr"], "제목", "본문");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("treats a malformed PREVIEW_MAIL_TO as unset", async () => {
    env.VERCEL_ENV = "preview";
    env.PREVIEW_MAIL_TO = "a@snu.ac.kr, b@snu.ac.kr";
    await dispatchEmail("t", ["x@snu.ac.kr"], "제목", "본문");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

const RAW = [
  "From: club@snu.ac.kr",
  "To: one@snu.ac.kr,",
  " two@snu.ac.kr",
  "Bcc: three@snu.ac.kr",
  "Subject: hi",
  "",
  "To: this line is body text",
  "",
].join("\r\n");

describe("dispatchRaw on a preview", () => {
  it("uploads the message untouched outside a preview", async () => {
    await dispatchRaw("t", Buffer.from(RAW));
    expect(Buffer.from(fetchSpy.mock.calls[0][1].body).toString()).toBe(RAW);
  });

  it("replaces every recipient header and leaves the body alone", async () => {
    env.VERCEL_ENV = "preview";
    env.PREVIEW_MAIL_TO = "check@snu.ac.kr";

    await dispatchRaw("t", Buffer.from(RAW));

    const sent = Buffer.from(fetchSpy.mock.calls[0][1].body).toString();
    const [head, body] = sent.split("\r\n\r\n");
    expect(head.split("\r\n")).toEqual([
      "To: check@snu.ac.kr",
      "X-SNUMPS-Preview-Original-Recipients: 3",
      "From: club@snu.ac.kr",
      "Subject: hi",
    ]);
    expect(body).toBe("To: this line is body text\r\n");
  });

  it("sends nothing on a preview without PREVIEW_MAIL_TO", async () => {
    env.VERCEL_ENV = "preview";
    await dispatchRaw("t", Buffer.from(RAW));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps non-ASCII bytes exact", () => {
    const bytes = Buffer.concat([
      Buffer.from("To: a@snu.ac.kr\r\nSubject: x\r\n\r\n"),
      Buffer.from("한글 본문", "utf8"),
    ]);
    const out = rerouteRaw(bytes, "check@snu.ac.kr").raw;
    expect(out.subarray(out.length - 13).toString("utf8")).toBe("한글 본문");
  });
});
