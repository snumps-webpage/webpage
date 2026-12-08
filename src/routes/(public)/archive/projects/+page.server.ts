import { archiveList, publicProjects } from "$lib/server/public/archive-lists";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const { items, dataAvailable } = await archiveList(
    "projects",
    publicProjects,
  );
  return { projects: items, dataAvailable };
};
