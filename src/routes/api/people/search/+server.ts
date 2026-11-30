import { json } from "@sveltejs/kit";
import {
  requireAdminAction,
  requireCapabilityAction,
} from "$lib/server/auth-guards";
import { CAPABILITIES } from "$lib/server/core/capabilities";
import { searchMembers, searchSpeakers } from "$lib/server/services/speakers";
import type { RequestHandler } from "./$types";

const MAX_QUERY = 40;

/**
 * 연사 지정용 사람 검색. 세미나를 신청할 수 있는 회원(참여 권한)과 관리자만.
 * 결과는 id·이름·학과(또는 소속)뿐이다 — 연락처·약력은 보내지 않는다.
 *   GET ?kind=member|speaker&q=<1~40자>
 */
export const GET: RequestHandler = async ({ url, locals }) => {
  const kind = url.searchParams.get("kind");
  const q = (url.searchParams.get("q") ?? "").trim();
  if (
    (kind !== "member" && kind !== "speaker") ||
    q.length === 0 ||
    q.length > MAX_QUERY
  )
    return json({ error: "VALIDATION_FAILED" }, { status: 400 });

  const participant = await requireCapabilityAction(
    locals,
    CAPABILITIES.PARTICIPATE,
  );
  if (!participant.allowed && !(await requireAdminAction(locals)).allowed)
    return json({ error: "FORBIDDEN" }, { status: 403 });

  const items =
    kind === "member" ? await searchMembers(q) : await searchSpeakers(q);
  return json(
    { items },
    // 사람 목록이다 — 공유 캐시·브라우저 캐시에 남기지 않는다.
    { headers: { "cache-control": "private, no-store" } },
  );
};
