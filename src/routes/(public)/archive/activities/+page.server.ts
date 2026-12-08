import {
  archiveList,
  publicActivities,
} from "$lib/server/public/archive-lists";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const { items, dataAvailable } = await archiveList(
    "activities",
    publicActivities,
  );
  return { activities: items, dataAvailable };
};
