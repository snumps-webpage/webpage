import { describe, expect, it, vi } from "vitest";

/**
 * Each archive list page loads its own list. When the data layer cannot be
 * reached the page still renders: its load returns an empty list and
 * `dataAvailable: false`, which the page shows as "기록을 불러오지 못했다".
 * The notice pages (`/archive/problems` etc.) have no load and are unaffected.
 */

vi.mock("$lib/server/data/tables", () => ({
  getTable: vi.fn(async () => {
    throw new Error("store unreachable");
  }),
}));

import { load as seminarsLoad } from "./seminars/+page.server";
import { load as studiesLoad } from "./studies/+page.server";
import { load as activitiesLoad } from "./activities/+page.server";
import { load as galleryLoad } from "./gallery/+page.server";
import { load as projectsLoad } from "./projects/+page.server";

const pages = [
  ["seminars", seminarsLoad],
  ["studies", studiesLoad],
  ["activities", activitiesLoad],
  ["gallery", galleryLoad],
  ["projects", projectsLoad],
] as const;

describe("archive list pages when the data layer is unreachable", () => {
  it.each(pages)(
    "%s returns an empty list and dataAvailable: false instead of throwing",
    async (key, load) => {
      const data = (await load({} as never)) as Record<string, unknown>;
      expect(data.dataAvailable).toBe(false);
      expect(data[key]).toEqual([]);
    },
  );
});
