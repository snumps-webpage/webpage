import { error } from "@sveltejs/kit";
import { getPublicSeminar } from "$lib/server/public/archive";
import { httpGuard } from "$lib/server/core/http";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params }) => {
  // 404 (no such seminar) and 503 (cannot reach the data layer) are different
  // facts; httpGuard keeps the AppError's status instead of flattening to 500.
  const seminar = await httpGuard(() => getPublicSeminar(params.id));
  if (!seminar) throw error(404, "Not Found");
  return { seminar };
};
