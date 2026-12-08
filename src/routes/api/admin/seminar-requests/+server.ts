import { json } from "@sveltejs/kit";
import { requireAdminRest, restGuard } from "$lib/server/core/http";
import { getTable } from "$lib/server/data/tables";
import type { MemberSummaryMap } from "$lib/server/data/admin-queue-views";
import type { RequestHandler } from "./$types";
import {
  adminSeminarRequestItem,
  byCreatedAtAsc,
  directorySummaryIndex,
} from "$lib/server/data/admin-queue-views";
import { nowKstIso } from "$lib/server/core/time";

/** Admin polling: pending seminar proposals (§8-3). */
export const GET: RequestHandler = async ({ locals }) =>
  restGuard(async () => {
    const denied = await requireAdminRest(locals);
    if (denied) return denied;

    const requests = await getTable("seminar-requests");
    const pending = requests
      .filter((r) => r.status === "pending")
      .sort(byCreatedAtAsc);
    // Polled every 30s by two dashboards; with an empty queue the index has
    // nothing to resolve, and building it reads the legacy archive as well.
    const summaries: MemberSummaryMap =
      pending.length > 0 ? await directorySummaryIndex() : new Map();
    return json({
      // The queue envelope — FRONTEND-DECISIONS §3-5 declares these three keys
      // and no others; the client parses with that schema and strips the rest.
      success: true,
      items: pending.map((r) => adminSeminarRequestItem(r, summaries)),
      generatedAt: nowKstIso(),
    });
  });
