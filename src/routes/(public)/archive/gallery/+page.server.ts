import { archiveList, publicGallery } from "$lib/server/public/archive-lists";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const { items, dataAvailable } = await archiveList("gallery", publicGallery);
  return { gallery: items, dataAvailable };
};
