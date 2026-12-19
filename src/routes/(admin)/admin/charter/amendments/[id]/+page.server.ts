import { error, fail, redirect } from "@sveltejs/kit";
import { z } from "zod";
import {
  CHARTER_LIMITS as L,
  latestEdition,
  treeProblems,
} from "$lib/domain/charter";
import { fieldIssues, formText } from "$lib/domain/form-data";
import {
  ensureAdmin,
  handleAdminAction,
  requireActor,
} from "$lib/server/auth-guards";
import { AppError } from "$lib/server/core/errors";
import { nowKstIso } from "$lib/server/core/time";
import {
  CharterNodeId,
  CharterNodeSchema,
  type CharterDraft,
} from "$lib/server/data/schemas";
import { getTable } from "$lib/server/data/tables";
import { sendCharterPromulgation } from "$lib/server/mail/announcements";
import {
  DRAFT_EDIT_CONFLICT_MESSAGE,
  amendmentVersion,
  charterAdminView,
  draftRefProblems,
  fillCharterRecord,
  fillableRecord,
  promulgateAmendment,
  promulgationAuthority,
  updateAmendmentDraft,
  withdrawAmendment,
} from "$lib/server/services/charter";
import {
  FILL_FIELDS,
  isRealDate,
  parseMeta,
  recordFillForm,
} from "../../forms";
import type { PageServerLoad } from "./$types";

/**
 * 개정안 하나 — 초안 편집기, 공포, (공포된 이관 기록의) 기록 채우기.
 * docs/specs/2026-12-19-charter-db-design.md §3·§4.
 */

const kstToday = () => nowKstIso().slice(0, 10);

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const load: PageServerLoad = async ({ locals, params }) => {
  await ensureAdmin(locals, { silent: true });
  const { documents, editions, amendments } = await charterAdminView();
  const amendment = amendments.find((a) => a.id === params.id);
  if (!amendment) error(404, "Not Found");
  const members = await getTable("members");
  const nameOf = (id: string | null) =>
    id ? (members.find((m) => m.id === id)?.name ?? id) : null;
  const titleOf = new Map(documents.map((d) => [d.id, d.title]));
  const editionById = new Map(editions.map((e) => [e.id, e]));
  const latest = documents.map((d) => {
    const e = latestEdition(editions.filter((x) => x.documentId === d.id));
    return {
      documentId: d.id,
      title: d.title,
      body: e?.body ?? [],
      addenda: e?.addenda ?? [],
    };
  });
  const memberId = locals.member?.memberId ?? "";
  const today = kstToday();
  return {
    amendment: {
      id: amendment.id,
      title: amendment.title,
      kind: amendment.kind,
      status: amendment.status,
      reason: amendment.reason,
      proposedBy: amendment.proposedBy,
      proposedAt: amendment.proposedAt,
      resolvedAt: amendment.resolvedAt,
      promulgatedBy: nameOf(amendment.promulgatedBy),
      promulgatedAt: amendment.promulgatedAt,
      effectiveAt: amendment.effectiveAt,
      createdAt: amendment.createdAt,
      withdrawnAt: amendment.withdrawnAt,
    },
    drafts: amendment.drafts.map((d) => {
      const base = d.baseEditionId ? editionById.get(d.baseEditionId) : null;
      return {
        documentId: d.documentId,
        title: d.newDocument?.title ?? titleOf.get(d.documentId) ?? "",
        isNew: d.newDocument !== null,
        basisNodeId: d.newDocument?.basisNodeId ?? null,
        body: d.body,
        addendum: d.addendum,
        base: base
          ? {
              id: base.id,
              body: base.body,
              addenda: base.addenda,
              promulgatedAt: base.promulgatedAt,
              effectiveAt: base.effectiveAt,
            }
          : null,
      };
    }),
    latest,
    serverRefProblems: draftRefProblems(amendment, documents, editions),
    version: amendmentVersion(amendment),
    authority: await promulgationAuthority(memberId),
    fillable: fillableRecord(amendment, editions),
    today,
    /** 제29조 ①: 의결 뒤 3일 이내 공표 — 표시만 한다 */
    announceBy: amendment.resolvedAt ? addDays(amendment.resolvedAt, 3) : null,
  };
};

/** 편집기가 보내는 문서별 본문 — 초안의 다른 칸(바탕 판 등)은 저장된 값을 쓴다. */
const DraftEdit = z
  .object({
    documentId: z.string().min(1),
    body: z.array(CharterNodeSchema),
    addendum: z.array(CharterNodeSchema),
    newDocument: z
      .object({
        title: z.string().trim().min(1).max(L.documentTitle),
        basisNodeId: CharterNodeId.nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
const DraftEdits = z.array(DraftEdit).max(L.draftsPerAmendment);

function readDraftEdits(raw: string) {
  try {
    return DraftEdits.safeParse(JSON.parse(raw));
  } catch {
    return null;
  }
}

type Ctx = {
  request: Request;
  locals: App.Locals;
  params: { id: string };
};

async function storedAmendment(id: string) {
  const { amendments } = await charterAdminView();
  const a = amendments.find((x) => x.id === id);
  if (!a) throw new AppError("NOT_FOUND");
  return a;
}

export const actions = {
  save: async ({ request, locals, params }: Ctx) => {
    const data = await request.formData();
    return handleAdminAction(locals, async () => {
      const meta = parseMeta(data);
      const edits = readDraftEdits(formText(data, "drafts"));
      const issues: Record<string, string> = meta.success
        ? {}
        : { ...meta.issues };
      if (!edits?.success)
        issues.drafts =
          "본문을 읽지 못했습니다. 새로고침하기 전에 편집 내용을 따로 적어 두세요.";
      if (!meta.success || !edits?.success)
        return fail(400, { error: "VALIDATION_FAILED", issues });

      const stored = await storedAmendment(params.id);
      if (
        edits.data.length !== stored.drafts.length ||
        edits.data.some((e, i) => e.documentId !== stored.drafts[i].documentId)
      )
        return fail(400, {
          error: "VALIDATION_FAILED",
          issues: {
            drafts: "초안의 문서 목록이 바뀌었습니다. 새로고침해 주세요.",
          },
        });
      const drafts: CharterDraft[] = stored.drafts.map((d, i) => {
        const e = edits.data[i];
        return {
          ...d,
          body: e.body,
          addendum: e.addendum,
          newDocument:
            d.newDocument && e.newDocument
              ? { ...d.newDocument, ...e.newDocument }
              : d.newDocument,
        };
      });
      const shape = drafts.flatMap((d) => treeProblems(d.body, [d.addendum]));
      if (shape.length > 0)
        return fail(400, {
          error: "VALIDATION_FAILED",
          issues: { drafts: `본문 모양이 맞지 않습니다: ${shape[0]}` },
        });
      try {
        const updated = await updateAmendmentDraft(
          params.id,
          { ...meta.data, drafts },
          (await requireActor(locals)).memberId,
          { expectedVersion: formText(data, "version") },
        );
        return { operation: "saved", version: amendmentVersion(updated) };
      } catch (e) {
        if (
          e instanceof AppError &&
          e.code === "CONFLICT" &&
          e.userMessage === DRAFT_EDIT_CONFLICT_MESSAGE
        )
          return fail(409, {
            error: "CONFLICT",
            message: DRAFT_EDIT_CONFLICT_MESSAGE,
            conflict: true,
            currentVersion: amendmentVersion(await storedAmendment(params.id)),
          });
        throw e;
      }
    });
  },

  withdraw: async ({ locals, params }: Ctx) =>
    handleAdminAction(locals, async () => {
      await withdrawAmendment(params.id, (await requireActor(locals)).memberId);
      redirect(303, "/admin/charter");
    }),

  promulgate: async ({ request, locals, params }: Ctx) => {
    const data = await request.formData();
    return handleAdminAction(locals, async () => {
      const today = kstToday();
      const effectiveAt = formText(data, "effectiveAt").trim() || today;
      const sendMail = formText(data, "sendMail") === "on";
      const issues: Record<string, string> = {};
      if (!isRealDate(effectiveAt))
        issues.effectiveAt = "시행일 형식이 맞지 않습니다.";
      else if (effectiveAt < today)
        issues.effectiveAt = "시행일은 공포일(오늘)보다 앞설 수 없습니다.";
      if (formText(data, "confirmed") !== "yes")
        issues._form = "공포 확인을 거쳐 주세요.";
      if (Object.keys(issues).length > 0)
        return fail(400, { error: "VALIDATION_FAILED", issues });

      const { documents, editions, amendments } = await charterAdminView();
      const amendment = amendments.find((a) => a.id === params.id);
      if (!amendment) throw new AppError("NOT_FOUND");
      if (
        amendment.status === "draft" &&
        amendmentVersion(amendment) !== formText(data, "version")
      )
        return fail(409, {
          error: "CONFLICT",
          message:
            "화면을 연 뒤 초안이 바뀌었습니다. 새로고침해 지금 초안을 확인한 뒤 공포하세요.",
        });
      const refs = draftRefProblems(amendment, documents, editions).flatMap(
        (d) => d.problems,
      );
      if (refs.length > 0)
        return fail(400, {
          error: "VALIDATION_FAILED",
          message: `어긋난 참조 ${refs.length}곳을 고친 뒤 공포하세요.`,
        });

      const out = await promulgateAmendment(
        params.id,
        { effectiveAt },
        await requireActor(locals),
      );
      let mail: "off" | "sent" | "partial" | "failed" = "off";
      if (sendMail) {
        try {
          const sent = await sendCharterPromulgation({
            id: amendment.id,
            title: amendment.title,
            reason: amendment.reason,
            promulgatedAt: out.promulgatedAt,
            effectiveAt: out.effectiveAt,
          });
          mail = sent.ok ? "sent" : sent.sentAny ? "partial" : "failed";
        } catch (e) {
          console.error("[charter] promulgation mail failed:", e);
          mail = "failed";
        }
      }
      return {
        operation: "promulgated",
        promulgatedAt: out.promulgatedAt,
        effectiveAt: out.effectiveAt,
        mail,
      };
    });
  },

  fill: async ({ request, locals, params }: Ctx) => {
    const data = await request.formData();
    return handleAdminAction(locals, async () => {
      const values = Object.fromEntries(
        FILL_FIELDS.map((k) => [k, formText(data, k)]),
      );
      const parsed = recordFillForm.safeParse(values);
      const editions: Record<
        string,
        { promulgatedAt?: string; effectiveAt?: string }
      > = {};
      const issues: Record<string, string> = parsed.success
        ? {}
        : fieldIssues(parsed.error, [...FILL_FIELDS]);
      for (const [key, raw] of data.entries()) {
        const m = /^edition\.([^.]+)\.(promulgatedAt|effectiveAt)$/.exec(key);
        if (!m || typeof raw !== "string" || raw.trim() === "") continue;
        if (!isRealDate(raw.trim())) {
          issues[key] = "날짜 형식이 맞지 않습니다.";
          continue;
        }
        (editions[m[1]] ??= {})[m[2] as "promulgatedAt"] = raw.trim();
      }
      if (!parsed.success || Object.keys(issues).length > 0)
        return fail(400, { error: "VALIDATION_FAILED", issues, values });
      const fields = Object.fromEntries(
        Object.entries(parsed.data).filter(([, v]) => v !== ""),
      );
      if (Object.keys(fields).length + Object.keys(editions).length === 0)
        return fail(400, {
          error: "VALIDATION_FAILED",
          issues: { _form: "채울 값을 하나 이상 넣으세요." },
          values,
        });
      const out = await fillCharterRecord(
        params.id,
        { fields, editions },
        await requireActor(locals),
      );
      return { operation: "filled", filled: out.filled };
    });
  },
};
