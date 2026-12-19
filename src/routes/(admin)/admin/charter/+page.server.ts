import { fail, redirect } from "@sveltejs/kit";
import { z } from "zod/v4";
import {
  CHARTER_LIMITS as L,
  articleName,
  indexDocument,
  latestEdition,
} from "$lib/domain/charter";
import { formText } from "$lib/domain/form-data";
import {
  ensureAdmin,
  handleAdminAction,
  requireActor,
} from "$lib/server/auth-guards";
import { newId } from "$lib/server/core/id";
import type { CharterDraft } from "$lib/server/data/schemas";
import {
  charterAdminView,
  createAmendmentDraft,
  updateAmendmentDraft,
  withdrawAmendment,
} from "$lib/server/services/charter";
import { parseMeta } from "./forms";
import type { PageServerLoad } from "./$types";

/**
 * 회칙 개정안 목록과 새 초안 (docs/specs/2026-12-19-charter-db-design.md §4).
 * 초안을 만들면 편집기(/admin/charter/amendments/[id])로 간다.
 */
export const load: PageServerLoad = async ({ locals }) => {
  await ensureAdmin(locals, { silent: true });
  const { documents, editions, amendments } = await charterAdminView();
  const titleOf = new Map(documents.map((d) => [d.id, d.title]));
  const charter = documents.find((d) => d.kind === "charter");
  const charterLatest = charter
    ? latestEdition(editions.filter((e) => e.documentId === charter.id))
    : null;
  const basisArticles = charterLatest
    ? [...indexDocument(charterLatest.body).values()]
        .filter((i) => i.kind === "article")
        .map((i) => ({
          id: i.node.id,
          label: `${articleName(i)}(${i.node.title ?? ""})`,
        }))
    : [];
  const statusRank = { draft: 0, promulgated: 1, withdrawn: 2 } as const;
  return {
    documents: [...documents]
      .sort(
        (a, b) =>
          (a.kind === "charter" ? -1 : 0) - (b.kind === "charter" ? -1 : 0) ||
          a.order - b.order,
      )
      .map((d) => ({ id: d.id, title: d.title, kind: d.kind })),
    basisArticles,
    amendments: [...amendments]
      .sort(
        (a, b) =>
          statusRank[a.status] - statusRank[b.status] ||
          (b.promulgatedAt ?? b.createdAt ?? "").localeCompare(
            a.promulgatedAt ?? a.createdAt ?? "",
          ),
      )
      .map((a) => ({
        id: a.id,
        title: a.title,
        kind: a.kind,
        status: a.status,
        documents: a.drafts.map(
          (d) => d.newDocument?.title ?? titleOf.get(d.documentId) ?? "?",
        ),
        createdAt: a.createdAt,
        resolvedAt: a.resolvedAt,
        promulgatedAt: a.promulgatedAt,
        effectiveAt: a.effectiveAt,
        withdrawnAt: a.withdrawnAt,
      })),
  };
};

const newBylawForm = z.object({
  title: z
    .string()
    .trim()
    .min(1, "새 세칙의 이름을 적어 주세요.")
    .max(L.documentTitle, `세칙 이름은 ${L.documentTitle}자까지입니다.`),
  basisNodeId: z.string().trim(),
});

type Ctx = { request: Request; locals: App.Locals };
export const actions = {
  create: async ({ request, locals }: Ctx) => {
    const data = await request.formData();
    return handleAdminAction(locals, async () => {
      const meta = parseMeta(data);
      const documentIds = data
        .getAll("documentIds")
        .filter((v): v is string => typeof v === "string" && v !== "");
      const wantsBylaw = formText(data, "newBylaw") === "on";
      const bylaw = wantsBylaw
        ? newBylawForm.safeParse({
            title: formText(data, "bylawTitle"),
            basisNodeId: formText(data, "bylawBasisNodeId"),
          })
        : null;
      const { documents, editions } = await charterAdminView();
      const issues: Record<string, string> = meta.success
        ? {}
        : { ...meta.issues };
      if (documentIds.length === 0 && !wantsBylaw)
        issues.documentIds =
          "고칠 문서를 하나 이상 고르거나 새 세칙을 만드세요.";
      if (
        documentIds.some((id) => !documents.some((d) => d.id === id)) ||
        new Set(documentIds).size !== documentIds.length
      )
        issues.documentIds = "없는 문서가 섞였습니다. 새로고침해 주세요.";
      if (bylaw && !bylaw.success)
        issues.bylawTitle = bylaw.error.issues[0].message;
      if (bylaw?.success && bylaw.data.basisNodeId) {
        const charter = documents.find((d) => d.kind === "charter");
        const latest = charter
          ? latestEdition(editions.filter((e) => e.documentId === charter.id))
          : null;
        const info = latest
          ? indexDocument(latest.body).get(bylaw.data.basisNodeId)
          : undefined;
        if (info?.kind !== "article")
          issues.bylawBasisNodeId = "근거 조문은 회칙의 조에서 고르세요.";
      }
      if (!meta.success || Object.keys(issues).length > 0)
        return fail(400, {
          error: "VALIDATION_FAILED",
          issues,
          values: {
            ...meta.values,
            documentIds,
            newBylaw: wantsBylaw,
            bylawTitle: formText(data, "bylawTitle"),
            bylawBasisNodeId: formText(data, "bylawBasisNodeId"),
          },
        });

      const actorId = (await requireActor(locals)).memberId;
      const created = await createAmendmentDraft(
        meta.data,
        documentIds,
        actorId,
      );
      if (bylaw?.success) {
        const draft: CharterDraft = {
          documentId: newId(),
          baseEditionId: null,
          newDocument: {
            kind: "bylaw",
            title: bylaw.data.title,
            basisNodeId: bylaw.data.basisNodeId || null,
            order: Math.max(0, ...documents.map((d) => d.order)) + 1,
          },
          body: [],
          addendum: [],
        };
        await updateAmendmentDraft(
          created.id,
          { drafts: [...created.drafts, draft] },
          actorId,
        );
      }
      redirect(303, `/admin/charter/amendments/${created.id}`);
    });
  },
  withdraw: async ({ request, locals }: Ctx) => {
    const data = await request.formData();
    return handleAdminAction(locals, async () => {
      const id = formText(data, "id");
      if (!id) return fail(400, { error: "VALIDATION_FAILED" });
      await withdrawAmendment(id, (await requireActor(locals)).memberId);
      return { operation: "withdrawn", id };
    });
  },
};
