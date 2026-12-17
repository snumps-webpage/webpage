import { json } from "@sveltejs/kit";
import { requireAdminRest, restGuard } from "$lib/server/core/http";
import { TERM_PATTERN } from "$lib/server/core/semester";
import { nowKstIso } from "$lib/server/core/time";
import {
  exportMemberRoster,
  rosterFileName,
  type RosterScope,
} from "$lib/server/services/member-roster-export";
import type { RequestHandler } from "./$types";

/**
 * 관리자 전용 회원 명부 엑셀. `?term=26-2`(그 학기 등록자) 또는 `?term=all`(`?scope=all`, 전체).
 * 개인정보(이메일·전화번호·학번)를 한꺼번에 내보내므로 내려받을 때마다 감사 로그가 남고,
 * 응답은 다른 SSR 응답처럼 no-store다(최외곽 cacheShield).
 */
export const GET: RequestHandler = async ({ locals, url }) =>
  restGuard(async () => {
    const denied = await requireAdminRest(locals);
    if (denied) return denied;

    const term = url.searchParams.get("term") ?? "";
    let scope: RosterScope;
    if (url.searchParams.get("scope") === "all" || term === "all")
      scope = { kind: "all" };
    else if (TERM_PATTERN.test(term)) scope = { kind: "term", term };
    else
      return json(
        {
          success: false,
          error: "VALIDATION_FAILED",
          message: "학기(예: 26-2) 또는 scope=all을 지정해 주세요.",
        },
        { status: 400 },
      );

    const { xlsx } = await exportMemberRoster(scope, locals.member!.memberId);
    const name = rosterFileName(scope, nowKstIso().slice(0, 10));
    return new Response(new Uint8Array(xlsx), {
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="members.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "x-content-type-options": "nosniff",
      },
    });
  });
