import { describe, expect, it } from "vitest";
import {
  CharterAmendmentSchema,
  CharterDocumentSchema,
  CharterEditionSchema,
  type CharterAmendment,
  type CharterEdition,
} from "./charter";

const body = [
  {
    id: "c1",
    kind: "chapter" as const,
    title: "총칙",
    text: [],
    children: [
      {
        id: "a1",
        kind: "article" as const,
        title: "목적",
        text: [{ t: "목적은 " }, { ref: "a1", style: "article" as const }],
        children: [],
      },
    ],
  },
];

const edition = (over: Partial<CharterEdition> = {}): unknown => ({
  id: "e1",
  documentId: "charter",
  amendmentId: null,
  promulgatedAt: null,
  effectiveAt: null,
  body,
  addenda: [],
  ...over,
});

const draftAmendment = (over: Partial<CharterAmendment> = {}): unknown => ({
  id: "am1",
  title: "임기 개정",
  kind: "partial",
  status: "draft",
  reason: null,
  proposedBy: "executive-meeting",
  proposedAt: null,
  resolvedAt: null,
  drafts: [
    {
      documentId: "charter",
      baseEditionId: "e1",
      newDocument: null,
      body,
      addendum: [],
    },
  ],
  promulgatedBy: null,
  promulgatedAt: null,
  effectiveAt: null,
  editionIds: [],
  createdAt: "2026-12-19T10:00:00+09:00",
  updatedAt: "2026-12-19T10:00:00+09:00",
  withdrawnAt: null,
  ...over,
});

const messages = (r: {
  success: boolean;
  error?: { issues: { message: string }[] };
}) => (r.success ? [] : r.error!.issues.map((i) => i.message));

describe("charter table schemas", () => {
  it("accepts well-formed rows", () => {
    expect(CharterEditionSchema.safeParse(edition()).success).toBe(true);
    expect(CharterAmendmentSchema.safeParse(draftAmendment()).success).toBe(
      true,
    );
    expect(
      CharterDocumentSchema.safeParse({
        id: "bylaw-1",
        kind: "bylaw",
        title: "입회 세칙",
        basisNodeId: "a1",
        order: 1,
      }).success,
    ).toBe(true);
  });

  it("fails loudly on corrupt trees and unknown keys", () => {
    const broken = structuredClone(body);
    broken[0].children.push({ ...broken[0].children[0] }); // 같은 id
    expect(
      messages(CharterEditionSchema.safeParse(edition({ body: broken }))),
    ).toContain("body[0].children[1]: id a1가 겹친다");
    const typo = structuredClone(body) as unknown as {
      children: { txt?: unknown }[];
    }[];
    typo[0].children[0].txt = [];
    expect(
      CharterEditionSchema.safeParse(edition({ body: typo as never })).success,
    ).toBe(false);
    expect(
      CharterEditionSchema.safeParse({ ...(edition() as object), extra: 1 })
        .success,
    ).toBe(false);
    expect(
      CharterEditionSchema.safeParse(
        edition({
          body: [
            {
              ...body[0],
              children: [{ ...body[0].children[0], text: [{ ref: "a b" }] }],
            },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      CharterEditionSchema.safeParse(
        edition({ promulgatedAt: "2026-12-19", effectiveAt: "2026-12-18" }),
      ).success,
    ).toBe(false);
  });

  it("keeps amendment status and record fields consistent", () => {
    expect(
      messages(
        CharterAmendmentSchema.safeParse(
          draftAmendment({ promulgatedAt: "2026-12-19" }),
        ),
      ),
    ).toContain("공포되지 않은 개정안에 공포 기록");
    expect(
      messages(
        CharterAmendmentSchema.safeParse(
          draftAmendment({ status: "withdrawn" }),
        ),
      ),
    ).toContain("철회 상태와 철회 시각이 맞지 않는다");
    expect(
      messages(
        CharterAmendmentSchema.safeParse(
          draftAmendment({ status: "promulgated" }),
        ),
      ),
    ).toContain("공포된 개정안의 판 수가 초안 수와 다르다");
    const a = draftAmendment() as CharterAmendment;
    expect(
      messages(
        CharterAmendmentSchema.safeParse({
          ...a,
          drafts: [a.drafts[0], { ...a.drafts[0] }],
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        "한 개정안에 같은 문서의 초안이 둘",
        "초안들 사이에 노드 id가 겹친다",
      ]),
    );
    expect(
      messages(
        CharterAmendmentSchema.safeParse({
          ...a,
          drafts: [{ ...a.drafts[0], baseEditionId: null }],
        }),
      ).join(),
    ).toMatch(/새 문서이면 바탕 판이 없고/);
    expect(
      CharterDocumentSchema.safeParse({
        id: "charter",
        kind: "charter",
        title: "회칙",
        basisNodeId: "a1",
        order: 0,
      }).success,
    ).toBe(false);
  });
});
