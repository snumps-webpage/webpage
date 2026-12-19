import { z } from "zod";
import {
  CHARTER_LIMITS as L,
  documentRefProblems,
  externalTargets,
  latestEdition,
  selectEditions,
  type ExternalTarget,
  type RefProblem,
} from "$lib/domain/charter";
import type { AuthenticatedActor } from "$lib/server/core/actor";
import { AppError } from "$lib/server/core/errors";
import { newId } from "$lib/server/core/id";
import { nowKstIso } from "$lib/server/core/time";
import { audit, auditStamp } from "$lib/server/data/audit";
import { callFlow, type FlowResult } from "$lib/server/data/flows";
import {
  AMENDMENT_KINDS,
  AMENDMENT_PROPOSERS,
  CharterDraftSchema,
  DateOnly,
  type CharterAmendment,
  type CharterDocument,
  type CharterDraft,
  type CharterEdition,
} from "$lib/server/data/schemas";
import { getTable, getTableFresh, mutate } from "$lib/server/data/tables";

/**
 * 회칙·세칙 (docs/specs/2026-12-19-charter-db-design.md §3).
 *
 *   읽기     publicCharter(공개 — 공포된 판·개정만), charterAdminView(관리자)
 *   초안     createAmendmentDraft · updateAmendmentDraft · withdrawAmendment —
 *            관리자(호출하는 라우트가 requireAdmin으로 막는다). 개정안 한 행만
 *            고치므로 mutate(CAS)로 쓰고 감사 로그를 남긴다.
 *   공포     promulgateAmendment — flow_promulgate_charter_amendment가 회장 여부·
 *            바탕 판·참조를 지금 저장된 상태로 판정하고 판을 만든다.
 * 판(charter-editions)과 문서(charter-documents)는 공포 흐름만 쓴다 — 이 파일에
 * 그 표를 쓰는 코드는 없다(charter.test.ts가 저장소 전체에서 확인한다).
 */

const kstToday = () => nowKstIso().slice(0, 10);

// ---- 읽기 ---------------------------------------------------------------------------

export interface PublishedDocument {
  document: CharterDocument;
  /** 오래된 판부터 */
  editions: CharterEdition[];
  /** 오늘 시행 중인 판(없으면 null — 공개 화면에서 숨긴다) */
  current: CharterEdition | null;
  /** 공포됐지만 시행 전인 판 */
  scheduled: CharterEdition[];
}

/** 공포된 개정안 — 초안 본문은 판과 같으므로 빼고 보낸다. */
export type PublishedAmendment = Omit<CharterAmendment, "drafts">;

export interface PublicCharter {
  /** 회칙 먼저, 세칙은 order 순 */
  documents: PublishedDocument[];
  amendments: PublishedAmendment[];
}

const byDocumentOrder = (a: CharterDocument, b: CharterDocument) =>
  (a.kind === "charter" ? -1 : 0) - (b.kind === "charter" ? -1 : 0) ||
  a.order - b.order;

/** 공개 화면의 재료: 문서별 판(현행·시행 예정)과 공포된 개정안. */
export async function publicCharter(
  today: string = kstToday(),
): Promise<PublicCharter> {
  const [documents, editions, amendments] = await Promise.all([
    getTable("charter-documents"),
    getTable("charter-editions"),
    getTable("charter-amendments"),
  ]);
  return {
    documents: [...documents].sort(byDocumentOrder).map((document) => {
      const sel = selectEditions(
        editions.filter((e) => e.documentId === document.id),
        today,
      );
      return {
        document,
        editions: sel.ordered,
        current: sel.current,
        scheduled: sel.scheduled,
      };
    }),
    amendments: amendments
      .filter((a) => a.status === "promulgated")
      .map(({ drafts: _drafts, ...rest }) => rest),
  };
}

export interface CharterAdminView {
  documents: CharterDocument[];
  editions: CharterEdition[];
  amendments: CharterAmendment[];
}

/** 관리자 화면: 표 세 개 그대로(초안 포함). */
export async function charterAdminView(): Promise<CharterAdminView> {
  const [documents, editions, amendments] = await Promise.all([
    getTable("charter-documents"),
    getTable("charter-editions"),
    getTable("charter-amendments"),
  ]);
  return { documents, editions, amendments };
}

/**
 * 초안의 어긋난 참조 — 편집기의 경고와 공포 전 확인용. 초안 문서끼리, 그리고
 * 초안이 없는 문서의 최신 판과 서로 참조할 수 있다. "missing"이 하나라도 있으면
 * 공포는 거부된다(흐름이 같은 규칙으로 다시 본다).
 */
export function draftRefProblems(
  amendment: Pick<CharterAmendment, "drafts">,
  documents: readonly CharterDocument[],
  editions: readonly CharterEdition[],
): { documentId: string; problems: RefProblem[] }[] {
  const finals = new Map<
    string,
    {
      title: string;
      body: CharterDraft["body"];
      addenda: CharterEdition["addenda"];
    }
  >();
  for (const d of documents) {
    const latest = latestEdition(editions.filter((e) => e.documentId === d.id));
    if (latest)
      finals.set(d.id, {
        title: d.title,
        body: latest.body,
        addenda: latest.addenda,
      });
  }
  for (const draft of amendment.drafts) {
    const base = finals.get(draft.documentId);
    finals.set(draft.documentId, {
      title:
        draft.newDocument?.title ??
        documents.find((d) => d.id === draft.documentId)?.title ??
        "",
      body: draft.body,
      addenda: [
        ...(base?.addenda ?? []),
        ...(draft.addendum.length
          ? [{ amendmentId: "draft", nodes: draft.addendum }]
          : []),
      ],
    });
  }
  return amendment.drafts.map((draft) => {
    const external = new Map<string, ExternalTarget>();
    for (const [id, f] of finals)
      if (id !== draft.documentId)
        for (const [nodeId, target] of externalTargets(
          id,
          f.title,
          f.body,
          f.addenda,
        ))
          external.set(nodeId, target);
    const own = finals.get(draft.documentId)!;
    return {
      documentId: draft.documentId,
      problems: documentRefProblems(own.body, own.addenda, external),
    };
  });
}

// ---- 초안 -------------------------------------------------------------------------

const OptionalDate = DateOnly.nullable();
const Reason = z
  .string()
  .trim()
  .max(L.amendmentReason)
  .nullable()
  .transform((s) => (s === "" ? null : s));

/** 개정안의 이름·종류·발의 정보 — 관리자 입력 */
export const AmendmentMetaInput = z
  .object({
    title: z.string().trim().min(1).max(L.amendmentTitle),
    kind: z.enum(AMENDMENT_KINDS),
    reason: Reason,
    proposedBy: z.enum(AMENDMENT_PROPOSERS).nullable(),
    proposedAt: OptionalDate,
    resolvedAt: OptionalDate,
  })
  .strict();
export type AmendmentMetaInput = z.input<typeof AmendmentMetaInput>;

export const AmendmentPatchInput = AmendmentMetaInput.partial()
  .extend({ drafts: z.array(CharterDraftSchema).max(L.draftsPerAmendment) })
  .partial()
  .strict();
export type AmendmentPatchInput = z.input<typeof AmendmentPatchInput>;

function parsed<S extends z.ZodTypeAny>(
  schema: S,
  input: unknown,
): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION_FAILED");
  return r.data;
}

/** 기존 문서의 초안은 그 문서가 있어야 하고, 새 세칙 id는 아직 없어야 한다. */
async function assertDraftDocuments(drafts: readonly CharterDraft[]) {
  const documents = await getTableFresh("charter-documents");
  const known = new Set(documents.map((d) => d.id));
  for (const d of drafts)
    if ((d.newDocument === null) !== known.has(d.documentId))
      throw new AppError("VALIDATION_FAILED", {
        userMessage:
          d.newDocument === null
            ? "없는 문서의 초안입니다."
            : "이미 있는 문서 id로 새 세칙을 만들 수 없습니다.",
      });
}

/**
 * 새 개정안(초안). 고칠 문서마다 그 문서의 최신 판을 그대로 복사한 초안을
 * 만든다 — 편집기가 이것을 고친다. 새 세칙은 updateAmendmentDraft로 초안을 더한다.
 */
export async function createAmendmentDraft(
  meta: AmendmentMetaInput,
  documentIds: readonly string[],
  actorId: string,
): Promise<CharterAmendment> {
  const input = parsed(AmendmentMetaInput, meta);
  if (new Set(documentIds).size !== documentIds.length)
    throw new AppError("VALIDATION_FAILED");
  const [documents, editions] = await Promise.all([
    getTableFresh("charter-documents"),
    getTableFresh("charter-editions"),
  ]);
  const drafts: CharterDraft[] = documentIds.map((documentId) => {
    if (!documents.some((d) => d.id === documentId))
      throw new AppError("NOT_FOUND");
    const base = latestEdition(
      editions.filter((e) => e.documentId === documentId),
    );
    if (!base) throw new AppError("NOT_FOUND");
    return {
      documentId,
      baseEditionId: base.id,
      newDocument: null,
      body: structuredClone(base.body),
      addendum: [],
    };
  });
  const now = nowKstIso();
  const row: CharterAmendment = {
    id: newId(),
    ...input,
    status: "draft",
    drafts,
    promulgatedBy: null,
    promulgatedAt: null,
    effectiveAt: null,
    editionIds: [],
    createdAt: now,
    updatedAt: now,
    withdrawnAt: null,
  };
  await mutate("charter-amendments", (rows) => [...rows, row]);
  await audit({
    actorMemberId: actorId,
    action: "charter.amendment-create",
    targetTable: "charter-amendments",
    targetId: row.id,
    detail: { documentIds: [...documentIds] },
  });
  return row;
}

/** 초안 상태인 개정안 한 행을 바꾼다. 공포·철회된 개정안이면 CONFLICT. */
async function patchDraft(
  id: string,
  change: (a: CharterAmendment) => CharterAmendment,
): Promise<CharterAmendment> {
  let out: CharterAmendment | undefined;
  await mutate("charter-amendments", (rows) => {
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) throw new AppError("NOT_FOUND");
    if (rows[idx].status !== "draft")
      throw new AppError("CONFLICT", {
        userMessage: "이미 공포됐거나 철회된 개정안은 고칠 수 없습니다.",
      });
    out = change(rows[idx]);
    const next = [...rows];
    next[idx] = out;
    return next;
  });
  return out!;
}

/**
 * 초안 고치기 — 이름·종류·발의 정보와 문서별 초안 본문(drafts 전체를 바꾼다).
 * 트리 모양은 저장 스키마가 거부하고(VALIDATION_FAILED), 어긋난 참조는
 * 저장된다(편집 중일 수 있다 — draftRefProblems로 경고, 공포가 막는다).
 */
export async function updateAmendmentDraft(
  id: string,
  patch: AmendmentPatchInput,
  actorId: string,
): Promise<CharterAmendment> {
  const input = parsed(AmendmentPatchInput, patch);
  if (input.drafts) await assertDraftDocuments(input.drafts);
  const updated = await patchDraft(id, (a) => ({
    ...a,
    ...input,
    updatedAt: nowKstIso(),
  }));
  await audit({
    actorMemberId: actorId,
    action: "charter.amendment-update",
    targetTable: "charter-amendments",
    targetId: id,
    detail: { fields: Object.keys(input) },
  });
  return updated;
}

/** 초안 철회. 철회된 개정안은 다시 열지 않는다(새로 만든다). */
export async function withdrawAmendment(
  id: string,
  actorId: string,
): Promise<void> {
  const now = nowKstIso();
  await patchDraft(id, (a) => ({
    ...a,
    status: "withdrawn",
    withdrawnAt: now,
    updatedAt: now,
  }));
  await audit({
    actorMemberId: actorId,
    action: "charter.amendment-withdraw",
    targetTable: "charter-amendments",
    targetId: id,
  });
}

// ---- 공포 -------------------------------------------------------------------------

export const PROMULGATION_MESSAGES: Record<string, string> = {
  "not-president": "공포는 공포일이 속한 학기의 회장만 할 수 있습니다.",
  "not-draft": "이미 공포됐거나 철회된 개정안입니다.",
  "stale-base":
    "초안을 만든 뒤 다른 개정이 공포됐습니다. 최신 판을 바탕으로 초안을 다시 만드세요.",
  "no-drafts": "고칠 문서가 없는 개정안은 공포할 수 없습니다.",
  "edition-ids": "공포 요청이 올바르지 않습니다. 다시 시도하세요.",
  "effective-date":
    "시행일은 공포일이나 이전 판의 시행일보다 앞설 수 없습니다.",
  "duplicate-node-id": "조문 id가 겹칩니다. 초안을 다시 저장한 뒤 공포하세요.",
  "dangling-ref":
    "없는 조문을 가리키는 참조나 근거 조문이 있습니다. 고친 뒤 공포하세요.",
};

export interface PromulgationResult {
  editionIds: string[];
  promulgatedAt: string;
  effectiveAt: string;
}

/**
 * 공포. 공포일은 오늘(KST)이고, 시행일을 주지 않으면 공포일이다(제29조 ②).
 * 메일 알림은 호출자가 이 함수가 끝난 뒤(커밋 뒤) 보낸다.
 */
export async function promulgateAmendment(
  amendmentId: string,
  opts: { effectiveAt?: string | null },
  actor: AuthenticatedActor,
): Promise<PromulgationResult> {
  const effectiveAt = parsed(OptionalDate, opts.effectiveAt ?? null);
  const amendments = await getTableFresh("charter-amendments");
  const amendment = amendments.find((a) => a.id === amendmentId);
  if (!amendment) throw new AppError("NOT_FOUND");
  const out = await callFlow<FlowResult & PromulgationResult>(
    "flow_promulgate_charter_amendment",
    {
      amendmentId,
      actor,
      now: nowKstIso(),
      effectiveAt,
      // 흐름이 초안 수와 대조한다 — 그 사이 초안이 바뀌면 edition-ids로 거부
      editionIds: amendment.drafts.map(() => newId()),
      ...auditStamp(),
    },
    { messages: PROMULGATION_MESSAGES },
  );
  return {
    editionIds: out.editionIds,
    promulgatedAt: out.promulgatedAt,
    effectiveAt: out.effectiveAt,
  };
}
