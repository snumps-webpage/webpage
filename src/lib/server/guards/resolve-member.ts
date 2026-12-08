import {
  bootstrapAdminActorId,
  isBootstrapAdminEmail,
} from "$lib/server/core/admin-bootstrap";
import { capabilitiesFor } from "$lib/server/core/capabilities";
import { AppError } from "$lib/server/core/errors";
import { currentTerm } from "$lib/server/core/semester";
import { MemberSchema, PrivateInfoSchema } from "$lib/server/data/schemas";
import { readRpc } from "$lib/server/data/store";
import type { MemberContext } from "./zone";

/**
 * Session-hook member matching (IMPLEMENTATION-SPEC BE-21):
 * email → rel_private_info → rel_members → rel_registrations via a single
 * indexed Postgres RPC (`flow_resolve_member_by_email`), avoiding full-table
 * scans on every authenticated request.
 * Explicitly exempt from audit logging (API-SPEC §1-5) — it runs on every request.
 *
 * S9: members/private-info는 학기별 등록제의 "새 DB"다 — 노션 이주분은
 * legacy-members/legacy-private-info(기록 전용)에 있고 로그인 매칭에 쓰지 않는다.
 * 이번 학기 등록 여부(registrations)에서 capability 집합이 파생된다.
 */

interface ResolveMemberRpcResult {
  found: boolean;
  info?: unknown;
  member?: unknown;
  registered?: boolean;
}

export async function resolveMember(
  email: string,
): Promise<MemberContext | null> {
  const normalized = email.trim().toLowerCase();
  const term = currentTerm();

  let res: ResolveMemberRpcResult;
  try {
    res = await readRpc<ResolveMemberRpcResult>(
      "flow_resolve_member_by_email",
      { email: normalized, term },
    );
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error("[auth] resolveMember store call failed:", e);
    throw new AppError("SERVICE_UNAVAILABLE");
  }

  if (!res?.found || !res.info) {
    // 관리자 부트스트랩(회원 행이 없는 동안만): 관리자 존 접근 + 가입 신청.
    // 회원 존 capability는 없음(등록 전) — 승인 전환이 isAdmin을 회원 행에
    // 스탬프하면 그때부터 D4(회원 레코드가 관리자 진실)로 복귀한다.
    if (isBootstrapAdminEmail(normalized)) {
      return {
        memberId: bootstrapAdminActorId(normalized),
        privateInfoId: null,
        name: "관리자",
        status: "regular",
        isAdmin: true,
        isAlumni: false,
        registered: false,
        capabilities: [],
      };
    }
    return null;
  }

  if (!res.member) return null;

  const parsedInfo = PrivateInfoSchema.safeParse(res.info);
  const parsedMember = MemberSchema.safeParse(res.member);
  if (!parsedInfo.success || !parsedMember.success) {
    throw new Error("resolveMember row validation failed");
  }
  const info = parsedInfo.data;
  const member = parsedMember.data;
  const registered = res.registered === true;

  return {
    memberId: member.id,
    privateInfoId: info.id,
    name: member.name,
    status: member.status,
    // D4: 회원 행이 있으면 isAdmin은 레코드가 유일 진실 (env는 부트스트랩 전용)
    isAdmin: member.isAdmin && member.status !== "withdrawn",
    isAlumni: member.isAlumni,
    registered,
    capabilities: capabilitiesFor({
      isAlumni: member.isAlumni,
      registered,
      withdrawn: member.status === "withdrawn",
    }),
  };
}

export async function hasApplication(email: string): Promise<boolean> {
  // Indexed live lookup on rel_applications (lower(email)) so newly submitted/
  // withdrawn applications route accurately across instances, and store outages
  // propagate to the zone guard (503) instead of misrouting waiting applicants.
  const normalized = email.trim().toLowerCase();
  try {
    const res = await readRpc<{ exists?: boolean }>(
      "flow_has_application_by_email",
      { email: normalized },
    );
    return res?.exists === true;
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error("[auth] hasApplication store call failed:", e);
    throw new AppError("SERVICE_UNAVAILABLE");
  }
}
