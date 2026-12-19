import { z } from "zod";
import {
  CHARTER_LIMITS as L,
  NODE_ID_PATTERN,
  NODE_KINDS,
  REF_STYLES,
  treeProblems,
  walk,
  type CharterNode,
} from "$lib/domain/charter";
import { DateOnly, DateTime, Id } from "./common";

/**
 * 회칙·세칙 (docs/specs/2026-12-19-charter-db-design.md §2). 표 3개:
 *   charter-documents   문서(회칙 하나, 세칙 여럿)
 *   charter-editions    공포된 판 — 불변. 쓰는 곳은 공포 흐름
 *                       (flow_promulgate_charter_amendment)과 이관 시드뿐이다
 *   charter-amendments  개정안 — 초안은 관리자가 고치고, 공포로 확정된다
 * 트리 모양 규칙은 domain/charter/structure.ts가 정하고, 어기면 쓰기·읽기가 실패한다.
 */

export const CharterNodeId = z
  .string()
  .min(1)
  .max(L.nodeIdMax)
  .regex(NODE_ID_PATTERN);

export const SegmentSchema = z.union([
  z.object({ t: z.string().min(1).max(L.segmentText) }).strict(),
  z
    .object({ ref: CharterNodeId, style: z.enum(REF_STYLES).optional() })
    .strict(),
]);

export const CharterNodeSchema: z.ZodType<CharterNode> = z.lazy(() =>
  z
    .object({
      id: CharterNodeId,
      kind: z.enum(NODE_KINDS),
      title: z.string().min(1).max(L.title).optional(),
      unnumbered: z.literal(true).optional(),
      text: z.array(SegmentSchema).max(L.segmentsPerText),
      children: z.array(CharterNodeSchema),
    })
    .strict(),
);

const Nodes = z.array(CharterNodeSchema);

const reportTree = (
  ctx: z.RefinementCtx,
  body: CharterNode[],
  addenda: CharterNode[][],
) => {
  for (const message of treeProblems(body, addenda))
    ctx.addIssue({ code: z.ZodIssueCode.custom, message });
};

export const CHARTER_DOCUMENT_KINDS = ["charter", "bylaw"] as const;

export const CharterDocumentSchema = z
  .object({
    id: Id,
    kind: z.enum(CHARTER_DOCUMENT_KINDS),
    title: z.string().min(1).max(L.documentTitle),
    /** 세칙의 근거 조문(회칙의 조 노드 id). 회칙은 null */
    basisNodeId: CharterNodeId.nullable(),
    /** 세칙 목록 순서 */
    order: z.number().int().min(0),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.kind === "charter" && d.basisNodeId !== null)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "회칙에는 근거 조문이 없다",
      });
  });
export type CharterDocument = z.infer<typeof CharterDocumentSchema>;

export const AddendumBlockSchema = z
  .object({ amendmentId: Id.nullable(), nodes: Nodes })
  .strict();

export const CharterEditionSchema = z
  .object({
    id: Id,
    documentId: Id,
    /** 이 판을 만든 개정안. 이관한 최초 판은 null */
    amendmentId: Id.nullable(),
    /** 모르면 null(이관 기록) */
    promulgatedAt: DateOnly.nullable(),
    /** 제29조 ②: 따로 정하지 않으면 공포일. 모르면 null */
    effectiveAt: DateOnly.nullable(),
    body: Nodes,
    /** 이 판까지 누적된 부칙 — 개정 순서대로 */
    addenda: z.array(AddendumBlockSchema),
  })
  .strict()
  .superRefine((e, ctx) => {
    reportTree(
      ctx,
      e.body,
      e.addenda.map((b) => b.nodes),
    );
    if (
      e.promulgatedAt !== null &&
      e.effectiveAt !== null &&
      e.effectiveAt < e.promulgatedAt
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "시행일이 공포일보다 앞이다",
      });
  });
export type CharterEdition = z.infer<typeof CharterEditionSchema>;

export const NewCharterDocumentSchema = z
  .object({
    kind: z.literal("bylaw"),
    title: z.string().min(1).max(L.documentTitle),
    basisNodeId: CharterNodeId.nullable(),
    order: z.number().int().min(0),
  })
  .strict();

/** 개정안이 문서 하나에 대해 내는 새 본문. */
export const CharterDraftSchema = z
  .object({
    documentId: Id,
    /** 초안의 바탕이 된 판. 새 세칙이면 null — 공포 때 그 문서의 최신 판이어야 한다 */
    baseEditionId: Id.nullable(),
    /** 새 세칙 신설이면 그 문서의 정보, 아니면 null */
    newDocument: NewCharterDocumentSchema.nullable(),
    body: Nodes,
    /** 이 개정이 이 문서에 붙이는 부칙(조 목록). 없으면 [] */
    addendum: Nodes,
  })
  .strict()
  .superRefine((d, ctx) => {
    reportTree(ctx, d.body, [d.addendum]);
    if ((d.baseEditionId === null) !== (d.newDocument !== null))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "새 문서이면 바탕 판이 없고, 기존 문서이면 바탕 판이 있다",
      });
  });
export type CharterDraft = z.infer<typeof CharterDraftSchema>;

export const AMENDMENT_STATUSES = [
  "draft",
  "promulgated",
  "withdrawn",
] as const;
export const AMENDMENT_KINDS = ["enactment", "partial", "full"] as const;
/** 제28조 ②: 임원진 회의 또는 특위 회의가 발의한다 */
export const AMENDMENT_PROPOSERS = [
  "executive-meeting",
  "special-committee",
] as const;

export const CharterAmendmentSchema = z
  .object({
    id: Id,
    title: z.string().min(1).max(L.amendmentTitle),
    kind: z.enum(AMENDMENT_KINDS),
    status: z.enum(AMENDMENT_STATUSES),
    /** 개정 이유(공포문에 게시). 모르면 null */
    reason: z.string().min(1).max(L.amendmentReason).nullable(),
    proposedBy: z.enum(AMENDMENT_PROPOSERS).nullable(),
    proposedAt: DateOnly.nullable(),
    resolvedAt: DateOnly.nullable(),
    drafts: z.array(CharterDraftSchema).max(L.draftsPerAmendment),
    /** 공포한 회장(회원 id). 이관 기록이면 null */
    promulgatedBy: Id.nullable(),
    promulgatedAt: DateOnly.nullable(),
    effectiveAt: DateOnly.nullable(),
    /** 공포로 생긴 판(drafts와 같은 순서) */
    editionIds: z.array(Id),
    /** 이관 기록이면 null */
    createdAt: DateTime.nullable(),
    updatedAt: DateTime.nullable(),
    withdrawnAt: DateTime.nullable(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    const docs = a.drafts.map((d) => d.documentId);
    if (new Set(docs).size !== docs.length)
      issue("한 개정안에 같은 문서의 초안이 둘");
    const ids = a.drafts.flatMap((d) =>
      [...walk(d.body), ...walk(d.addendum)].map((n) => n.id),
    );
    if (new Set(ids).size !== ids.length)
      issue("초안들 사이에 노드 id가 겹친다");
    if (a.status === "promulgated") {
      if (a.editionIds.length !== a.drafts.length)
        issue("공포된 개정안의 판 수가 초안 수와 다르다");
      if (a.withdrawnAt !== null) issue("공포된 개정안에 철회 시각");
    } else {
      if (
        a.editionIds.length > 0 ||
        a.promulgatedBy !== null ||
        a.promulgatedAt !== null ||
        a.effectiveAt !== null
      )
        issue("공포되지 않은 개정안에 공포 기록");
      if ((a.status === "withdrawn") !== (a.withdrawnAt !== null))
        issue("철회 상태와 철회 시각이 맞지 않는다");
    }
  });
export type CharterAmendment = z.infer<typeof CharterAmendmentSchema>;
