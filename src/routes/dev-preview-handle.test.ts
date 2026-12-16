import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A preview role is a real account in the preview's database: the hook looks
 * its email up like any login, so admin and registration come from the data
 * and the flows' authority checks find its private-info row. Without such an
 * account it falls back to a placeholder that no flow knows.
 */

const role = vi.hoisted(() => ({ value: null as null | "member" | "admin" }));
const lookup = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock("$lib/server/dev-preview", async (importOriginal) => {
  const real = await importOriginal<typeof import("$lib/server/dev-preview")>();
  return {
    ...real,
    previewLoginResponse: () => null,
    resolveDevPreviewRole: () => role.value,
  };
});
vi.mock("$lib/server/guards/resolve-member", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("$lib/server/guards/resolve-member")
  >()),
  resolveMember: (email: string) => lookup.fn(email),
}));

import { devPreviewHandle } from "../hooks.server";

type HandleEvent = Parameters<typeof devPreviewHandle>[0]["event"];

const run = async () => {
  const event = {
    url: new URL("http://localhost/"),
    cookies: { get: () => undefined },
    locals: {},
  } as unknown as HandleEvent;
  await devPreviewHandle({
    event,
    resolve: (async () => new Response("ok")) as never,
  });
  return event.locals;
};

beforeEach(() => {
  lookup.fn.mockReset();
  role.value = null;
});

describe("devPreviewHandle", () => {
  it("uses the database account for the role's email", async () => {
    role.value = "admin";
    const account = { memberId: "m-admin", isAdmin: true };
    lookup.fn.mockResolvedValue(account);

    const locals = await run();

    expect(lookup.fn).toHaveBeenCalledWith("dev-admin@snu.ac.kr");
    expect(locals.member).toBe(account);
    expect((await locals.auth())?.user?.email).toBe("dev-admin@snu.ac.kr");
  });

  it("keeps the roles apart: the member role looks up its own email", async () => {
    role.value = "member";
    lookup.fn.mockResolvedValue(null);

    const locals = await run();

    expect(lookup.fn).toHaveBeenCalledWith("dev-member@snu.ac.kr");
    expect(locals.member).toMatchObject({
      memberId: "dev-preview-member",
      isAdmin: false,
    });
  });

  it("falls back to a per-role placeholder when the account is missing", async () => {
    role.value = "admin";
    lookup.fn.mockResolvedValue(null);

    expect((await run()).member).toMatchObject({
      memberId: "dev-preview-admin",
      isAdmin: true,
    });
  });

  it("leaves an ordinary request alone", async () => {
    const locals = await run();
    expect(lookup.fn).not.toHaveBeenCalled();
    expect(locals.member).toBeUndefined();
  });
});
