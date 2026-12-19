import { error } from "@sveltejs/kit";
import { httpGuard } from "$lib/server/core/http";
import { loadCharterPage } from "$lib/server/public/charter";
import type { PageServerLoad } from "./$types";

/** 현행 회칙 — DB의 공포된 판(docs/specs/2026-12-19-charter-db-design.md §4). */
export const load: PageServerLoad = async () => {
  const charter = await httpGuard(() => loadCharterPage());
  if (!charter) throw error(404, "Not Found");
  return { charter };
};
