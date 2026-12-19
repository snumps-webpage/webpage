import { error } from "@sveltejs/kit";
import { httpGuard } from "$lib/server/core/http";
import { loadBylawPage } from "$lib/server/public/charter";
import type { PageServerLoad } from "./$types";

/** 세칙 현행본. 없는 세칙이면 404. */
export const load: PageServerLoad = async ({ params }) => {
  const bylaw = await httpGuard(() => loadBylawPage(params.id));
  if (!bylaw) throw error(404, "Not Found");
  return { bylaw };
};
