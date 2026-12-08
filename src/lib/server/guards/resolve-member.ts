import {
  bootstrapAdminActorId,
  isBootstrapAdminEmail,
} from "$lib/server/core/admin-bootstrap";
import { capabilitiesFor } from "$lib/server/core/capabilities";
import { currentTerm } from "$lib/server/core/semester";
import { getTableFresh } from "$lib/server/data/tables";
import type { MemberContext } from "./zone";

/**
 * Session-hook member matching (IMPLEMENTATION-SPEC BE-21):
 * email → private-info row → members row, through live-version-checked reads.
 * Explicitly exempt from audit logging (API-SPEC §1-5) — it runs on every request.
 *
 * S9: members/private-info는 학기별 등록제의 "새 DB"다 — 노션 이주분은
 * legacy-members/legacy-private-info(기록 전용)에 있고 로그인 매칭에 쓰지 않는다.
 * 이번 학기 등록 여부(registrations)에서 capability 집합이 파생된다.
 */

export async function resolveMember(
  email: string,
): Promise<MemberContext | null> {
  const normalized = email.trim().toLowerCase();

  // Fetch all three authorization tables in one parallel round-trip instead of
  // 3 serial RTTs on every authenticated request.
  const [infos, members, registrations] = await Promise.all([
    getTableFresh("private-info"),
    getTableFresh("members"),
    getTableFresh("registrations"),
  ]);

  const info = infos.find((i) => i.email.toLowerCase() === normalized);
  if (!info) {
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
  const member = members.find((m) => m.id === info.memberId);
  if (!member) return null;

  const term = currentTerm();
  const registered = registrations.some(
    (r) => r.memberId === member.id && r.term === term,
  );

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
  // Use fresh version-checked reads so newly submitted/withdrawn applications
  // route accurately across instances, and let store outages propagate to the
  // zone guard (503) instead of misrouting waiting applicants to /signup.
  const normalized = email.trim().toLowerCase();
  const apps = await getTableFresh("applications");
  return apps.some((a) => a.email.toLowerCase() === normalized);
}
