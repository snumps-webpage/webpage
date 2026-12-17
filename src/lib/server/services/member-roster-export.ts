import { audit } from "$lib/server/data/audit";
import { getTable } from "$lib/server/data/tables";
import type {
  Member,
  PrivateInfo,
  Registration,
} from "$lib/server/data/schemas";
import { buildXlsx } from "$lib/server/export/xlsx";

/**
 * 관리자 회원 명부 엑셀 (/api/admin/members-export).
 *
 * 범위
 * - term: 그 학기 등록자(registrations) — 회원 자격의 행사 권한이 학기 등록에서 나온다(S9).
 * - all: 회원 표 전체(동문 포함).
 * 둘 다 탈퇴(유예 중 포함)한 회원은 뺀다 — 연락 대상이 아니다. 옛 회원 기록(legacy)은 들어가지 않는다.
 *
 * 열: 이름 · 학과 · 이메일 · 전화번호 · 학번. 모든 칸은 문자열 — 엑셀이 전화번호·학번의
 * 앞자리 0을 지우거나 날짜로 바꾸지 않게. 없는 값은 빈칸으로 둔다(지어내지 않는다).
 */

export type RosterScope = { kind: "term"; term: string } | { kind: "all" };

export const ROSTER_HEADER = ["이름", "학과", "이메일", "전화번호", "학번"];

export function rosterRows(
  scope: RosterScope,
  data: {
    members: readonly Member[];
    privateInfo: readonly PrivateInfo[];
    registrations: readonly Registration[];
  },
): string[][] {
  const infoByMember = new Map(data.privateInfo.map((p) => [p.memberId, p]));
  const inScope =
    scope.kind === "term"
      ? new Set(
          data.registrations
            .filter((r) => r.term === scope.term)
            .map((r) => r.memberId),
        )
      : null;

  return data.members
    .filter((m) => m.status !== "withdrawn")
    .filter((m) => !inScope || inScope.has(m.id))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, "ko-KR") || a.id.localeCompare(b.id),
    )
    .map((m) => {
      const info = infoByMember.get(m.id);
      return [
        m.name,
        m.department,
        info?.email ?? "",
        info?.phone ?? "",
        info?.studentId ?? "",
      ];
    });
}

export function rosterFileName(scope: RosterScope, date: string): string {
  return scope.kind === "term"
    ? `회원명부-${scope.term}-${date}.xlsx`
    : `회원명부-전체-${date}.xlsx`;
}

/**
 * 명부를 만들고, 내려받은 사실을 감사 로그에 남긴다(값이 아니라 범위와 행 수만).
 * 감사 기록이 실패하면 파일도 내주지 않는다 — 기록 없는 개인정보 반출을 만들지 않는다.
 */
export async function exportMemberRoster(
  scope: RosterScope,
  actorMemberId: string,
): Promise<{ xlsx: Buffer; rows: number }> {
  const [members, privateInfo, registrations] = await Promise.all([
    getTable("members"),
    getTable("private-info"),
    getTable("registrations"),
  ]);
  const rows = rosterRows(scope, { members, privateInfo, registrations });
  await audit({
    actorMemberId,
    action: "private-info.export",
    targetTable: "private-info",
    targetId: scope.kind === "term" ? `term:${scope.term}` : "all",
    detail: {
      scope: scope.kind,
      ...(scope.kind === "term" ? { term: scope.term } : {}),
      rows: rows.length,
      columns: ROSTER_HEADER,
    },
  });
  const sheet = scope.kind === "term" ? `${scope.term} 회원` : "전체 회원";
  return {
    xlsx: buildXlsx([ROSTER_HEADER, ...rows], sheet),
    rows: rows.length,
  };
}
