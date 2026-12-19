import { newId } from "$lib/server/core/id";
import { insertAuditRow } from "./store";
import type { TableName } from "./schemas";

/**
 * Audit channel (API-SPEC §1-5, revised by SUPABASE-MIGRATION-SPEC §3): one
 * append-only Postgres `audit_log` row per entry — the INSERT is the append,
 * so log writes never contend with table mutations.
 * detail must carry field NAMES only, never PII values.
 */

export type AuditAction =
  | "private-info.read"
  | "private-info.export" // 관리자 회원 명부 엑셀 — 범위·행 수만 기록
  | "private-info.update"
  | "member.set-status"
  | "member.auto-promote" // 매일 자동 승급 (services/member-standing.ts)
  | "member.set-roles"
  | "member.set-admin"
  | "member.revoke-alumni"
  | "study.set-organizer"
  | "study.set-participants"
  | "event.update"
  | "executive-profile.update"
  | "withdrawal.request"
  | "withdrawal.cancel"
  | "withdrawal.hold"
  | "withdrawal.release-hold"
  | "withdrawal.auto-anonymize"
  // 회칙 개정안 초안 (services/charter.ts). 공포(charter.promulgate)는 흐름이 쓴다.
  | "charter.amendment-create"
  | "charter.amendment-update"
  | "charter.amendment-withdraw";

export interface AuditEntry {
  actorMemberId: string | "system"; // cron = "system"
  action: AuditAction;
  targetTable: TableName | "attendance-queue";
  targetId: string;
  detail?: Record<string, unknown>;
}

/**
 * Id and time for an audit row a SQL flow appends in its own transaction
 * (app_audit) — the same values `audit` would give it.
 */
export function auditStamp(): { auditId: string; auditAt: string } {
  return { auditId: newId(), auditAt: new Date().toISOString() };
}

export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await insertAuditRow({
      id: newId(),
      at: new Date().toISOString(),
      actor: entry.actorMemberId,
      action: entry.action,
      target_tb: entry.targetTable,
      target_id: entry.targetId,
      detail: entry.detail ?? null,
    });
  } catch (e) {
    // Withdrawal-lifecycle entries are destruction evidence: their loss must
    // fail the action itself. Everything else logs and moves on.
    if (entry.action.startsWith("withdrawal.")) throw e;
    console.error("[audit] write failed:", entry.action, e);
  }
}
