import { archiveList, publicSeminars } from "$lib/server/public/archive-lists";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const { items, dataAvailable } = await archiveList(
    "seminars",
    publicSeminars,
  );
  return { seminars: items, dataAvailable };
};
