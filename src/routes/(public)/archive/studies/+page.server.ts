import { archiveList, publicStudies } from "$lib/server/public/archive-lists";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const { items, dataAvailable } = await archiveList("studies", publicStudies);
  return { studies: items, dataAvailable };
};
