// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./store", () => import("./store-memory"));

import * as storeMemory from "./store-memory";
import {
  __putRawDoc,
  __reset,
  __setReadsFail,
  readTablesBatch,
} from "./store-memory";
import {
  _resetDataLayerForTests,
  getTable,
  getTableFresh,
  mutate,
} from "./tables";
import { invalidateCache } from "$lib/server/cache";
import { AppError } from "$lib/server/core/errors";
import { newId } from "$lib/server/core/id";

beforeEach(async () => {
  await __reset();
  _resetDataLayerForTests({ backoffBaseMs: 1 });
  await Promise.all([
    invalidateCache("table_gallery-dinner"),
    invalidateCache("table_role-titles"),
    invalidateCache("table_seminar-series"),
    invalidateCache("table_speakers"),
  ]);
});

afterEach(() => {
  __setReadsFail(false);
  vi.restoreAllMocks();
});

describe("batched conditional table reads (flow_read_tables)", () => {
  it("coalesces concurrent getTable misses into a single readTablesBatch call", async () => {
    await mutate("gallery-dinner", () => [
      { id: newId(), year: "2026", photos: [], activityId: null },
    ]);
    await mutate("role-titles", () => [
      { id: newId(), title: "회장", updatedAt: "2026-09-01T00:00:00+09:00" },
    ]);
    await Promise.all([
      invalidateCache("table_gallery-dinner"),
      invalidateCache("table_role-titles"),
      invalidateCache("table_seminar-series"),
    ]);
    _resetDataLayerForTests();

    const batchSpy = vi.spyOn(storeMemory, "readTablesBatch");
    const [gallery, roles, series] = await Promise.all([
      getTable("gallery-dinner"),
      getTable("role-titles"),
      getTable("seminar-series"),
    ]);

    expect(batchSpy).toHaveBeenCalledTimes(1);
    expect(batchSpy).toHaveBeenCalledWith({
      "gallery-dinner": null,
      "role-titles": null,
      "seminar-series": null,
    });
    expect(gallery).toHaveLength(1);
    expect(roles).toHaveLength(1);
    expect(series).toEqual([]);
  });

  it("omits doc over the wire for unchanged versions and fetches only changed tables in 1 RTT", async () => {
    await mutate("gallery-dinner", () => [
      { id: newId(), year: "2026", photos: [], activityId: null },
    ]);
    await mutate("role-titles", () => [
      { id: newId(), title: "회장", updatedAt: "2026-09-01T00:00:00+09:00" },
    ]);

    const first = await readTablesBatch({
      "gallery-dinner": null,
      "role-titles": null,
    });
    expect(first["gallery-dinner"].changed).toBe(true);
    expect(first["gallery-dinner"].doc).toBeDefined();
    expect(first["role-titles"].changed).toBe(true);

    // Mutate only role-titles directly in DB; gallery-dinner stays at its version.
    await __putRawDoc("table", "role-titles", {
      schemaVersion: 1,
      rows: [
        { id: newId(), title: "회장", updatedAt: "2026-09-01T00:00:00+09:00" },
        {
          id: newId(),
          title: "부회장",
          updatedAt: "2026-09-01T00:00:00+09:00",
        },
      ],
    });

    const second = await readTablesBatch({
      "gallery-dinner": first["gallery-dinner"].version,
      "role-titles": first["role-titles"].version,
    });
    expect(second["gallery-dinner"].changed).toBe(false);
    expect("doc" in second["gallery-dinner"]).toBe(false);
    expect(second["role-titles"].changed).toBe(true);
    expect(second["role-titles"].doc).toBeDefined();

    // Fresh reads reuse unchanged rows and pick up the updated table in 1 batch.
    const [gRows, rRows] = await Promise.all([
      getTableFresh("gallery-dinner"),
      getTableFresh("role-titles"),
    ]);
    expect(gRows).toHaveLength(1);
    expect(rRows).toHaveLength(2);
  });

  it("isolates decode errors to the invalid table without failing healthy siblings", async () => {
    await mutate("gallery-dinner", () => [
      { id: newId(), year: "2026", photos: [], activityId: null },
    ]);
    await __putRawDoc("table", "role-titles", {
      schemaVersion: 99,
      rows: [],
    });
    await Promise.all([
      invalidateCache("table_gallery-dinner"),
      invalidateCache("table_role-titles"),
    ]);
    _resetDataLayerForTests();

    const [galleryRes, rolesRes] = await Promise.allSettled([
      getTable("gallery-dinner"),
      getTable("role-titles"),
    ]);
    expect(galleryRes.status).toBe("fulfilled");
    if (galleryRes.status === "fulfilled") {
      expect(galleryRes.value).toHaveLength(1);
    }
    expect(rolesRes.status).toBe("rejected");
    if (rolesRes.status === "rejected") {
      expect(String(rolesRes.reason)).toMatch(/envelope validation/);
    }
  });

  it("maps store outages to SERVICE_UNAVAILABLE for every waiter in the batch", async () => {
    __setReadsFail(true);
    const results = await Promise.allSettled([
      getTableFresh("gallery-dinner"),
      getTableFresh("role-titles"),
    ]);
    for (const r of results) {
      expect(r.status).toBe("rejected");
      if (r.status === "rejected") {
        expect(r.reason).toBeInstanceOf(AppError);
        expect((r.reason as AppError).code).toBe("SERVICE_UNAVAILABLE");
      }
    }
  });
});
