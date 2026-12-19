import { error } from "@sveltejs/kit";
import { httpGuard } from "$lib/server/core/http";
import { loadAmendment } from "$lib/server/public/charter";
import type { PageServerLoad } from "./$types";

/** 공포된 개정 하나: 공포문·신구조문대비표·부칙. 초안·철회·없는 id는 404. */
export const load: PageServerLoad = async ({ params }) => {
  const page = await httpGuard(() => loadAmendment(params.id));
  if (!page) throw error(404, "Not Found");
  return page;
};
