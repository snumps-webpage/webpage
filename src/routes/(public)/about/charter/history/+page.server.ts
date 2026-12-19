import { httpGuard } from "$lib/server/core/http";
import { loadCharterHistory } from "$lib/server/public/charter";
import type { PageServerLoad } from "./$types";

/** 회칙·세칙 개정 목록 — 최근 것부터, 맨 끝에 이관한 최초 판. */
export const load: PageServerLoad = async () => ({
  entries: await httpGuard(() => loadCharterHistory()),
});
