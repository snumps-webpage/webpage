import { z } from "zod/v4";
import { CHARTER_LIMITS as L } from "$lib/domain/charter";
import { fieldIssues, formText } from "$lib/domain/form-data";

/**
 * 회칙 개정 관리자 폼의 입력 검증 (/admin/charter, /admin/charter/amendments/[id]).
 * 실패는 쓰기 없이 `fail(400, { error: "VALIDATION_FAILED", issues, values })` —
 * 저장 계층(services/charter.ts)의 스키마가 한 번 더 본다.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 실제 있는 날짜인가("2026-02-30" 거부). */
export const isRealDate = (s: string) => {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const optionalDate = z
  .string()
  .trim()
  .refine((s) => s === "" || isRealDate(s), "날짜 형식이 맞지 않습니다.")
  .transform((s) => (s === "" ? null : s));

export const amendmentMetaForm = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "개정명을 적어 주세요.")
      .max(L.amendmentTitle, `개정명은 ${L.amendmentTitle}자까지입니다.`),
    kind: z.enum(["enactment", "partial", "full"], {
      error: "개정 종류를 고르세요.",
    }),
    reason: z
      .string()
      .trim()
      .max(L.amendmentReason, `개정 이유는 ${L.amendmentReason}자까지입니다.`)
      .transform((s) => (s === "" ? null : s)),
    proposedBy: z
      .enum(["", "executive-meeting", "special-committee"], {
        error: "발의 기구를 고르세요.",
      })
      .transform((s) => (s === "" ? null : s)),
    proposedAt: optionalDate,
    resolvedAt: optionalDate,
  })
  .refine(
    (m) =>
      m.proposedAt === null ||
      m.resolvedAt === null ||
      m.proposedAt <= m.resolvedAt,
    { path: ["resolvedAt"], message: "의결일이 발의일보다 앞입니다." },
  );
export type AmendmentMetaForm = z.output<typeof amendmentMetaForm>;

export const META_FIELDS = [
  "title",
  "kind",
  "reason",
  "proposedBy",
  "proposedAt",
  "resolvedAt",
] as const;

export function metaValues(data: FormData) {
  return Object.fromEntries(
    META_FIELDS.map((k) => [k, formText(data, k)]),
  ) as Record<(typeof META_FIELDS)[number], string>;
}

export function parseMeta(data: FormData) {
  const values = metaValues(data);
  const parsed = amendmentMetaForm.safeParse(values);
  return parsed.success
    ? { success: true as const, data: parsed.data, values }
    : {
        success: false as const,
        values,
        issues: fieldIssues(parsed.error, [...META_FIELDS]) as Record<
          string,
          string
        >,
      };
}

/** 기록 채우기: 빈 칸은 "채우지 않음". 값이 있는 칸만 보낸다. */
const fillDate = z
  .string()
  .trim()
  .refine((s) => s === "" || isRealDate(s), "날짜 형식이 맞지 않습니다.");

export const recordFillForm = z.object({
  title: z
    .string()
    .trim()
    .max(L.amendmentTitle, `개정명은 ${L.amendmentTitle}자까지입니다.`)
    .refine(
      (s) => !/^\d{4}-\d{2}-\d{2} 개정$/.test(s),
      "날짜만 있는 자리표시 이름 대신 개정명을 적어 주세요.",
    ),
  reason: z
    .string()
    .trim()
    .max(L.amendmentReason, `개정 이유는 ${L.amendmentReason}자까지입니다.`),
  proposedBy: z.enum(["", "executive-meeting", "special-committee"], {
    error: "발의 기구를 고르세요.",
  }),
  proposedAt: fillDate,
  resolvedAt: fillDate,
  promulgatedAt: fillDate,
  effectiveAt: fillDate,
});
export const FILL_FIELDS = [
  "title",
  "reason",
  "proposedBy",
  "proposedAt",
  "resolvedAt",
  "promulgatedAt",
  "effectiveAt",
] as const;
