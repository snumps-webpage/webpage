import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$env/dynamic/private", () => ({ env: {} })); // no REDIS_URL — local tier only

import { invalidateCache, withCache } from "./cache";

/**
 * The local tier is per-instance: a write clears the map of the instance that
 * wrote it and nothing else, so the local TTL is the upper bound on how long
 * another warm instance keeps serving the old rows. 15s is the default for
 * `table_` keys; tables that no in-app path writes can afford far longer, and
 * say so per call.
 */

const SECOND = 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-13T00:00:00.000Z"));
});

afterEach(async () => {
  await invalidateCache("table_members");
  await invalidateCache("table_legacy-members");
  vi.useRealTimers();
});

async function countedFetches(key: string, localTtlMs?: number) {
  let calls = 0;
  const read = () =>
    withCache(
      key,
      300_000,
      async () => ++calls,
      localTtlMs ? { localTtlMs } : undefined,
    );
  return { read, calls: () => calls };
}

describe("local tier TTL", () => {
  it("caps table_ keys at 15s by default", async () => {
    const { read, calls } = await countedFetches("table_members");

    await read();
    vi.advanceTimersByTime(14 * SECOND);
    await read();
    expect(calls()).toBe(1);

    vi.advanceTimersByTime(2 * SECOND);
    await read();
    expect(calls()).toBe(2);
  });

  it("honours a longer localTtlMs from the caller", async () => {
    const { read, calls } = await countedFetches(
      "table_legacy-members",
      120 * SECOND,
    );

    await read();
    vi.advanceTimersByTime(60 * SECOND);
    await read();
    expect(calls()).toBe(1); // still live — the 15s cap does not apply

    vi.advanceTimersByTime(61 * SECOND);
    await read();
    expect(calls()).toBe(2); // expired at 120s
  });

  it("still drops the entry on invalidation, whatever the TTL", async () => {
    const { read, calls } = await countedFetches(
      "table_legacy-members",
      120 * SECOND,
    );

    await read();
    await invalidateCache("table_legacy-members");
    await read();

    expect(calls()).toBe(2);
  });
});

describe("invalidation against an in-flight read", () => {
  // LB03-1: a read that started before a write finished after it and planted
  // the rows it had read — the invalidation was undone, and the writer's own
  // next read (same instance, even without Redis) got the old rows for 15s.
  it("does not let a read that began before it re-plant the old value", async () => {
    let release!: (v: string) => void;
    const slow = withCache(
      "table_members",
      300_000,
      () => new Promise<string>((r) => (release = r)),
    );
    await Promise.resolve(); // the read is now waiting on its fetcher

    await invalidateCache("table_members"); // a write committed meanwhile
    release("rows from before the write");
    expect(await slow).toBe("rows from before the write"); // its caller still gets them

    let calls = 0;
    const next = await withCache("table_members", 300_000, async () => {
      calls++;
      return "rows after the write";
    });
    expect(next).toBe("rows after the write");
    expect(calls).toBe(1);
  });
});

describe("what the cache hands out", () => {
  // LB03-5: the local tier stored and returned the caller's object itself, so
  // a caller that sorted or edited it in place changed what every later
  // request on this instance read. The value is frozen, deeply: a mutation is
  // an immediate TypeError instead of silent shared state.
  it("is frozen all the way down", async () => {
    const rows = await withCache("table_members", 300_000, async () => [
      { id: "m1", tags: ["a"] },
    ]);

    expect(() => rows.push({ id: "m2", tags: [] })).toThrow(TypeError);
    expect(() => {
      rows[0].id = "changed";
    }).toThrow(TypeError);
    expect(() => rows[0].tags.push("b")).toThrow(TypeError);

    const again = await withCache("table_members", 300_000, async () => []);
    expect(again).toEqual([{ id: "m1", tags: ["a"] }]);
  });
});

describe("concurrent cache misses", () => {
  it("shares one in-flight read among simultaneous callers", async () => {
    let release!: (value: string[]) => void;
    let calls = 0;
    const pending = new Promise<string[]>((resolve) => {
      release = resolve;
    });
    const fetcher = () => {
      calls++;
      return pending;
    };
    const reads = Array.from({ length: 100 }, () =>
      withCache("table_members", 300_000, fetcher),
    );
    await Promise.resolve();
    const observed = calls;
    release(["fresh"]);
    const values = await Promise.all(reads);
    expect(observed).toBe(1);
    expect(values.every((rows) => rows === values[0])).toBe(true);
  });

  it("does not share an obsolete read with callers after invalidation", async () => {
    let release!: (value: string) => void;
    const old = withCache(
      "table_members",
      300_000,
      () =>
        new Promise<string>((r) => {
          release = r;
        }),
    );
    await Promise.resolve();
    await invalidateCache("table_members");
    const fresh = withCache("table_members", 300_000, async () => "fresh");
    release("stale");
    expect(await old).toBe("stale");
    expect(await fresh).toBe("fresh");
    expect(
      await withCache("table_members", 300_000, async () => "unexpected"),
    ).toBe("fresh");
  });

  it("drops a rejected in-flight read so recovery can retry", async () => {
    let fail!: (error: Error) => void;
    let calls = 0;
    const pending = new Promise<string>((_, reject) => {
      fail = reject;
    });
    const fetcher = () => {
      calls++;
      return pending;
    };
    const one = withCache("table_members", 300_000, fetcher);
    const two = withCache("table_members", 300_000, fetcher);
    const outcome = Promise.allSettled([one, two]);
    await Promise.resolve();
    const observed = calls;
    fail(new Error("synthetic outage"));
    expect((await outcome).every((r) => r.status === "rejected")).toBe(true);
    expect(observed).toBe(1);
    expect(
      await withCache("table_members", 300_000, async () => "recovered"),
    ).toBe("recovered");
  });

  it("skipCache bypasses both reading and writing the local tier", async () => {
    await withCache("table_members", 300_000, async () => "bypassed", {
      skipCache: true,
    });
    let calls = 0;
    const got = await withCache("table_members", 300_000, async () => {
      calls++;
      return "fresh";
    });
    expect(got).toBe("fresh");
    expect(calls).toBe(1);
  });
});
