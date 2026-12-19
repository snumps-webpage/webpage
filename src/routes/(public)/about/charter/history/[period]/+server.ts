import { redirect } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

/**
 * 옛 개정본 주소(/about/charter/history/2024-11-29 등). 회칙이 DB로 옮겨 오며
 * 판은 /about/charter/editions/[id], 개정은 /about/charter/amendments/[id]가
 * 됐다 — 옛 식별자는 어느 판과도 짝이 없으므로 개정 목록으로 보낸다.
 */
export const GET: RequestHandler = () => {
  redirect(308, "/about/charter/history");
};
