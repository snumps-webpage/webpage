import { error } from "@sveltejs/kit";
import { httpGuard } from "$lib/server/core/http";
import { loadEdition } from "$lib/server/public/charter";
import type { PageServerLoad } from "./$types";

/** 판 하나의 전문과 시행 기간. 없는 id는 404. */
export const load: PageServerLoad = async ({ params }) => {
  const page = await httpGuard(() => loadEdition(params.id));
  if (!page) throw error(404, "Not Found");
  return page;
};
