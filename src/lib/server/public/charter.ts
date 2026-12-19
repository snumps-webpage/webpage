import {
  articleHistories,
  diffDocuments,
  externalTargets,
  indexDocument,
  lastAmended,
  orderEditions,
  resolveSegments,
  type CharterNode,
  type DiffRow,
  type ExternalTarget,
  type RefContext,
} from "$lib/domain/charter";
import {
  AMENDMENT_KIND_LABEL,
  PROPOSER_LABEL,
  amendmentMark,
  amendmentPath,
  documentPath,
  editionPath,
  type ViewAddendum,
  type ViewDocument,
  type ViewLink,
  type ViewNode,
  type ViewPart,
} from "$lib/charter-view";
import type { CharterDocument, CharterEdition } from "$lib/server/data/schemas";
import {
  publicCharter,
  type PublicCharter,
  type PublishedAmendment,
  type PublishedDocument,
} from "$lib/server/services/charter";

/**
 * 회칙·세칙 공개 화면의 재료 (docs/specs/2026-12-19-charter-db-design.md §4).
 * publicCharter(공포된 판·개정만)를 화면 모양(`$lib/charter-view`)으로 푼다.
 * 공포한 회원 id 같은 운영 정보는 내보내지 않는다. 없는 id면 null — 라우트가 404로.
 *
 *   charterPage     /about/charter          현행본 + 시행 예정 + 세칙 목록
 *   bylawPage       /about/bylaws/[id]      세칙 현행본 + 근거 조문
 *   historyPage     /about/charter/history  개정 목록(최근 것부터) + 최초 판
 *   amendmentPage   /about/charter/amendments/[id]  공포문 + 신구조문대비표 + 부칙
 *   editionPage     /about/charter/editions/[id]    그 판의 전문
 */

// ---- 트리 → 화면 ------------------------------------------------------------------

interface Corpus {
  data: PublicCharter;
  documents: Map<string, PublishedDocument>;
  amendments: Map<string, PublishedAmendment>;
}

function corpus(data: PublicCharter): Corpus {
  return {
    data,
    documents: new Map(data.documents.map((d) => [d.document.id, d])),
    amendments: new Map(data.amendments.map((a) => [a.id, a])),
  };
}

const docHref = (d: CharterDocument) => documentPath(d.kind, d.id);

/** 다른 문서(현행본, 없으면 최신 판)의 노드 — 참조 링크가 그 문서 화면으로 간다. */
function externalFor(c: Corpus, documentId: string) {
  const out = new Map<string, ExternalTarget>();
  for (const d of c.data.documents) {
    if (d.document.id === documentId) continue;
    const ed = d.current ?? d.editions[d.editions.length - 1];
    if (!ed) continue;
    for (const [id, t] of externalTargets(
      d.document.id,
      d.document.title,
      ed.body,
      ed.addenda,
    ))
      out.set(id, t);
  }
  return out;
}

function partsOf(
  text: CharterNode["text"],
  ctx: RefContext,
  c: Corpus,
): ViewPart[] {
  return resolveSegments(text, ctx).map((p): ViewPart => {
    if (p.kind === "text") return { text: p.text, href: null };
    if (p.problem) return { text: p.text, href: null, missing: true };
    const target = p.documentId ? c.documents.get(p.documentId) : null;
    const base = target ? docHref(target.document) : "";
    return { text: p.text, href: `${base}#n-${p.targetId}` };
  });
}

/** 회칙 조문 id → 그 조를 근거로 한 세칙(공개된 판이 있는 것만) */
function bylawsByBasis(c: Corpus) {
  const out = new Map<string, ViewLink[]>();
  for (const d of c.data.documents) {
    const { document } = d;
    if (document.kind !== "bylaw" || !document.basisNodeId) continue;
    if (!d.current && d.scheduled.length === 0) continue;
    out.set(document.basisNodeId, [
      ...(out.get(document.basisNodeId) ?? []),
      { text: document.title, href: docHref(document) },
    ]);
  }
  return out;
}

/** 판 하나를 화면 모양으로. `history`는 그 판까지의 판(오래된 것부터, 개정 표시용). */
function viewDocument(
  c: Corpus,
  doc: PublishedDocument,
  edition: CharterEdition,
  history: readonly CharterEdition[],
): ViewDocument {
  const ctx: RefContext = {
    local: indexDocument(edition.body, edition.addenda),
    external: externalFor(c, doc.document.id),
  };
  const changes = articleHistories(history);
  const related =
    doc.document.kind === "charter" ? bylawsByBasis(c) : new Map();
  const usedAnchors = new Set<string>();

  const amendedMark = (id: string): ViewLink | null => {
    const last = lastAmended(changes.get(id) ?? []);
    if (!last) return null;
    const kind = last.change === "added" ? "added" : "changed";
    const a = last.amendmentId ? c.amendments.get(last.amendmentId) : null;
    if (!a)
      return {
        text: kind === "added" ? "신설" : "개정",
        href: editionPath(last.editionId),
      };
    return { text: amendmentMark(a, kind), href: amendmentPath(a.id) };
  };

  const node = (n: CharterNode, inAddendum: boolean): ViewNode => {
    const info = ctx.local.get(n.id)!;
    let anchor: string | null = null;
    if (n.kind === "chapter") anchor = info.label;
    if (n.kind === "article")
      anchor = inAddendum ? `부칙${info.label}` : info.label;
    // 부칙 묶음마다 제1조부터 센다 — 겹치는 이름 앵커는 처음 것에만
    if (anchor !== null) {
      if (usedAnchors.has(anchor)) anchor = null;
      else usedAnchors.add(anchor);
    }
    const isBodyArticle = n.kind === "article" && !inAddendum;
    return {
      id: n.id,
      kind: n.kind,
      label: info.label,
      title: n.title ?? null,
      unnumbered: n.unnumbered === true,
      anchor,
      parts: partsOf(n.text, ctx, c),
      children: n.children.map((ch) => node(ch, inAddendum)),
      amended: isBodyArticle ? amendedMark(n.id) : null,
      bylaws: isBodyArticle ? (related.get(n.id) ?? []) : [],
    };
  };

  return {
    id: doc.document.id,
    title: doc.document.title,
    body: edition.body.map((n) => node(n, false)),
    addenda: edition.addenda.map((b): ViewAddendum => {
      const a = b.amendmentId ? c.amendments.get(b.amendmentId) : null;
      return {
        amendment: a
          ? { text: a.title, href: amendmentPath(a.id) }
          : b.amendmentId
            ? { text: "개정", href: null }
            : null,
        nodes: b.nodes.map((n) => node(n, true)),
      };
    }),
  };
}

/** 그 판까지의 판(오래된 것부터) */
const upTo = (doc: PublishedDocument, edition: CharterEdition) =>
  doc.editions.slice(0, doc.editions.indexOf(edition) + 1);

export interface ScheduledNotice {
  editionId: string;
  editionHref: string;
  effectiveAt: string | null;
  amendment: ViewLink | null;
}

function scheduledNotices(c: Corpus, doc: PublishedDocument) {
  return doc.scheduled.map((e): ScheduledNotice => {
    const a = e.amendmentId ? c.amendments.get(e.amendmentId) : null;
    return {
      editionId: e.id,
      editionHref: editionPath(e.id),
      effectiveAt: e.effectiveAt,
      amendment: a ? { text: a.title, href: amendmentPath(a.id) } : null,
    };
  });
}

// ---- /about/charter, /about/bylaws/[id] ---------------------------------------------

export interface BylawEntry {
  id: string;
  title: string;
  href: string;
  /** 근거 조문("회칙 제5조(…)")과 그 링크 */
  basis: ViewLink | null;
}

/** 세칙의 근거 조문 — 회칙 현행본의 번호로 */
function basisLink(c: Corpus, basisNodeId: string | null): ViewLink | null {
  if (!basisNodeId) return null;
  const charter = c.data.documents.find((d) => d.document.kind === "charter");
  const ed = charter?.current;
  const info = ed ? indexDocument(ed.body, ed.addenda).get(basisNodeId) : null;
  if (!charter || !info) return { text: "근거 조문(없음)", href: null };
  const title = info.node.title ? `(${info.node.title})` : "";
  return {
    text: `${charter.document.title} ${info.label}${title}`,
    href: `${docHref(charter.document)}#n-${basisNodeId}`,
  };
}

export interface DocumentPageData {
  /** 시행 중인 판이 없으면 null(시행 예정만 있는 경우) */
  document: ViewDocument | null;
  title: string;
  /** 현행본의 판 id */
  editionId: string | null;
  scheduled: ScheduledNotice[];
}

function documentPage(c: Corpus, doc: PublishedDocument): DocumentPageData {
  return {
    title: doc.document.title,
    document: doc.current
      ? viewDocument(c, doc, doc.current, upTo(doc, doc.current))
      : null,
    editionId: doc.current?.id ?? null,
    scheduled: scheduledNotices(c, doc),
  };
}

export interface CharterPageData extends DocumentPageData {
  bylaws: BylawEntry[];
}

/** 현행 회칙. 회칙 문서가 없으면 null. */
export function charterPageFrom(data: PublicCharter): CharterPageData | null {
  const c = corpus(data);
  const doc = data.documents.find((d) => d.document.kind === "charter");
  if (!doc) return null;
  return {
    ...documentPage(c, doc),
    bylaws: data.documents
      .filter(
        (d) =>
          d.document.kind === "bylaw" &&
          (d.current !== null || d.scheduled.length > 0),
      )
      .map((d) => ({
        id: d.document.id,
        title: d.document.title,
        href: docHref(d.document),
        basis: basisLink(c, d.document.basisNodeId),
      })),
  };
}

export interface BylawPageData extends DocumentPageData {
  basis: ViewLink | null;
}

/** 세칙 하나. 없는 id·공개된 판이 없는 세칙이면 null. */
export function bylawPageFrom(
  data: PublicCharter,
  id: string,
): BylawPageData | null {
  const c = corpus(data);
  const doc = c.documents.get(id);
  if (!doc || doc.document.kind !== "bylaw") return null;
  if (!doc.current && doc.scheduled.length === 0) return null;
  return {
    ...documentPage(c, doc),
    basis: basisLink(c, doc.document.basisNodeId),
  };
}

// ---- /about/charter/history ---------------------------------------------------------

export interface HistoryEntry {
  /** 개정안이면 개정 id, 이관한 최초 판이면 판 id */
  id: string;
  title: string;
  /** "제정"·"일부개정"·"전부개정", 최초 판은 "최초 판" */
  kindLabel: string;
  promulgatedAt: string | null;
  effectiveAt: string | null;
  href: string;
  /** 고친 문서 제목 */
  documents: string[];
  state: "current" | "scheduled" | "past";
}

/** 개정 목록 — 최근 것부터, 맨 끝에 문서마다 이관한 최초 판. */
export function historyFrom(data: PublicCharter): HistoryEntry[] {
  const all = orderEditions(data.documents.flatMap((d) => d.editions));
  const pos = new Map(all.map((e, i) => [e.id, i]));
  const docOf = new Map(
    data.documents.flatMap((d) => d.editions.map((e) => [e.id, d] as const)),
  );
  const stateOf = (editionIds: readonly string[]): HistoryEntry["state"] => {
    let state: HistoryEntry["state"] = "past";
    for (const id of editionIds) {
      const d = docOf.get(id);
      if (!d) continue;
      if (d.current?.id === id) state = "current";
      else if (d.scheduled.some((e) => e.id === id) && state === "past")
        state = "scheduled";
    }
    return state;
  };

  const amendments = data.amendments
    .map((a) => ({
      a,
      at: Math.max(-1, ...a.editionIds.map((id) => pos.get(id) ?? -1)),
    }))
    .sort((x, y) => y.at - x.at)
    .map(({ a }): HistoryEntry => ({
      id: a.id,
      title: a.title,
      kindLabel: AMENDMENT_KIND_LABEL[a.kind] ?? a.kind,
      promulgatedAt: a.promulgatedAt,
      effectiveAt: a.effectiveAt,
      href: amendmentPath(a.id),
      documents: a.editionIds
        .map((id) => docOf.get(id)?.document.title)
        .filter((t): t is string => !!t),
      state: stateOf(a.editionIds),
    }));

  const originals = data.documents.flatMap((d) =>
    d.editions
      .filter((e) => e.amendmentId === null)
      .map((e): HistoryEntry => ({
        id: e.id,
        title: `${d.document.title} 최초 판`,
        kindLabel: "최초 판",
        promulgatedAt: e.promulgatedAt,
        effectiveAt: e.effectiveAt,
        href: editionPath(e.id),
        documents: [d.document.title],
        state: stateOf([e.id]),
      })),
  );
  return [...amendments, ...originals];
}

// ---- /about/charter/amendments/[id] -------------------------------------------------

/** 표시할 글 한 조각. changed면 개정 전후에서 달라진 부분(강조) */
export interface DiffPart {
  text: string;
  changed: boolean;
}

export interface DiffSide {
  /** "제2조 ②", "제18조 ① 2." */
  citation: string;
  title: DiffPart[] | null;
  text: DiffPart[];
}

export interface DiffViewRow {
  id: string;
  status: "added" | "removed" | "kept";
  moved: boolean;
  renumbered: boolean;
  old: DiffSide | null;
  new: DiffSide | null;
}

const TOKEN_PRODUCT_LIMIT = 250_000;

/**
 * 낱말 단위 비교(공백을 경계로, 공백도 조각으로 남긴다). 너무 길면 통째로
 * 바뀐 것으로 본다. 같으면 changed 없이 한 조각.
 */
export function wordDiff(
  before: string,
  after: string,
): { old: DiffPart[]; new: DiffPart[] } {
  if (before === after)
    return {
      old: before ? [{ text: before, changed: false }] : [],
      new: after ? [{ text: after, changed: false }] : [],
    };
  const a = before.split(/(\s+)/).filter((t) => t !== "");
  const b = after.split(/(\s+)/).filter((t) => t !== "");
  if (a.length * b.length > TOKEN_PRODUCT_LIMIT)
    return {
      old: before ? [{ text: before, changed: true }] : [],
      new: after ? [{ text: after, changed: true }] : [],
    };
  // LCS 표: lcs[i][j] = a[i..], b[j..]의 최장 공통 부분열 길이
  const lcs = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const oldParts: DiffPart[] = [];
  const newParts: DiffPart[] = [];
  const push = (list: DiffPart[], text: string, changed: boolean) => {
    const last = list[list.length - 1];
    if (last && last.changed === changed) last.text += text;
    else list.push({ text, changed });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push(oldParts, a[i++], false);
      push(newParts, b[j++], false);
    } else if (
      j < b.length &&
      (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])
    )
      push(newParts, b[j++], true);
    else push(oldParts, a[i++], true);
  }
  // 바뀐 낱말 사이의 공백만 남은 "같음" 조각은 바뀐 것에 붙인다(강조가 끊기지 않게)
  const glue = (list: DiffPart[]) =>
    list.reduce<DiffPart[]>((out, p, k) => {
      const prev = out[out.length - 1];
      const next = list[k + 1];
      if (!p.changed && p.text.trim() === "" && prev?.changed && next?.changed)
        prev.text += p.text;
      else if (prev && prev.changed === p.changed) prev.text += p.text;
      else out.push({ ...p });
      return out;
    }, []);
  return { old: glue(oldParts), new: glue(newParts) };
}

function diffRow(r: DiffRow): DiffViewRow {
  const o = r.old;
  const n = r.new;
  const texts = wordDiff(o?.text ?? "", n?.text ?? "");
  const titles =
    o?.title != null || n?.title != null
      ? wordDiff(o?.title ?? "", n?.title ?? "")
      : null;
  const side = (
    v: NonNullable<DiffRow["old"]>,
    which: "old" | "new",
  ): DiffSide => ({
    citation: v.citation,
    title: v.title === null || !titles ? null : titles[which],
    text: texts[which],
  });
  return {
    id: r.id,
    status: r.status,
    moved: r.moved,
    renumbered: r.renumbered,
    old: o ? side(o, "old") : null,
    new: n ? side(n, "new") : null,
  };
}

/**
 * "제1조~제30조 → 제2조~제31조" — 번호가 바뀐 조를 같은 폭으로 밀린 구간끼리
 * 묶는다(글도 바뀐 조는 대비표에도 있다).
 */
export function renumberNotes(rows: readonly DiffRow[]): string[] {
  const moved = rows.filter(
    (r) =>
      r.renumbered && r.old?.kind === "article" && r.new?.kind === "article",
  );
  const no = (label: string) => Number(/제(\d+)조/.exec(label)?.[1] ?? NaN);
  const runs: { from: number; to: number; shift: number }[] = [];
  for (const r of moved) {
    const a = no(r.old!.label);
    const b = no(r.new!.label);
    const last = runs[runs.length - 1];
    if (last && last.to + 1 === a && last.shift === b - a) last.to = a;
    else runs.push({ from: a, to: a, shift: b - a });
  }
  return runs.map(({ from, to, shift }) =>
    from === to
      ? `제${from}조 → 제${from + shift}조`
      : `제${from}조~제${to}조 → 제${from + shift}조~제${to + shift}조`,
  );
}

export interface AmendmentDocumentChange {
  documentTitle: string;
  documentHref: string;
  editionHref: string;
  /** 바탕 판(새 세칙이면 null) */
  baseEditionHref: string | null;
  rows: DiffViewRow[];
  renumbered: string[];
  /** 이 개정의 부칙 */
  addendum: ViewNode[];
}

export interface AmendmentPageData {
  amendment: {
    id: string;
    title: string;
    kindLabel: string;
    proposedBy: string | null;
    proposedAt: string | null;
    resolvedAt: string | null;
    promulgatedAt: string | null;
    effectiveAt: string | null;
    reason: string | null;
  };
  changes: AmendmentDocumentChange[];
}

/** 공포된 개정 하나. 없는(또는 공포되지 않은) id면 null. */
export function amendmentFrom(
  data: PublicCharter,
  id: string,
): AmendmentPageData | null {
  const c = corpus(data);
  const a = c.amendments.get(id);
  if (!a) return null;
  const changes: AmendmentDocumentChange[] = [];
  for (const editionId of a.editionIds) {
    const doc = data.documents.find((d) =>
      d.editions.some((e) => e.id === editionId),
    );
    const edition = doc?.editions.find((e) => e.id === editionId);
    if (!doc || !edition) continue;
    const i = doc.editions.indexOf(edition);
    const base = i > 0 ? doc.editions[i - 1] : null;
    const rows = diffDocuments(base ?? { body: [], addenda: [] }, edition, {
      before: externalFor(c, doc.document.id),
      after: externalFor(c, doc.document.id),
    });
    const view = viewDocument(c, doc, edition, upTo(doc, edition));
    const blockAt = edition.addenda.findIndex((b) => b.amendmentId === a.id);
    changes.push({
      documentTitle: doc.document.title,
      documentHref: docHref(doc.document),
      editionHref: editionPath(edition.id),
      baseEditionHref: base ? editionPath(base.id) : null,
      rows: rows.filter((r) => r.changed).map(diffRow),
      renumbered: renumberNotes(rows),
      addendum: blockAt === -1 ? [] : view.addenda[blockAt].nodes,
    });
  }
  return {
    amendment: {
      id: a.id,
      title: a.title,
      kindLabel: AMENDMENT_KIND_LABEL[a.kind] ?? a.kind,
      proposedBy: a.proposedBy ? (PROPOSER_LABEL[a.proposedBy] ?? null) : null,
      proposedAt: a.proposedAt,
      resolvedAt: a.resolvedAt,
      promulgatedAt: a.promulgatedAt,
      effectiveAt: a.effectiveAt,
      reason: a.reason,
    },
    changes,
  };
}

// ---- /about/charter/editions/[id] ---------------------------------------------------

export interface EditionPageData {
  edition: {
    id: string;
    documentTitle: string;
    documentHref: string;
    state: "current" | "scheduled" | "past";
    /** 이 판의 시행일 */
    from: string | null;
    /** 다음 판의 시행일(현행·시행 예정이면 null) */
    to: string | null;
    /** 다음 판을 만든 개정 */
    next: ViewLink | null;
    amendment: ViewLink | null;
    promulgatedAt: string | null;
  };
  document: ViewDocument;
}

/** 판 하나의 전문. 없는 id면 null. */
export function editionFrom(
  data: PublicCharter,
  id: string,
): EditionPageData | null {
  const c = corpus(data);
  const doc = data.documents.find((d) => d.editions.some((e) => e.id === id));
  const edition = doc?.editions.find((e) => e.id === id);
  if (!doc || !edition) return null;
  const i = doc.editions.indexOf(edition);
  const nextEdition = doc.editions[i + 1] ?? null;
  const link = (amendmentId: string | null): ViewLink | null => {
    const a = amendmentId ? c.amendments.get(amendmentId) : null;
    return a ? { text: a.title, href: amendmentPath(a.id) } : null;
  };
  const state: EditionPageData["edition"]["state"] =
    doc.current?.id === id
      ? "current"
      : doc.scheduled.some((e) => e.id === id)
        ? "scheduled"
        : "past";
  return {
    edition: {
      id,
      documentTitle: doc.document.title,
      documentHref: docHref(doc.document),
      state,
      from: edition.effectiveAt,
      to: state === "past" ? (nextEdition?.effectiveAt ?? null) : null,
      next:
        state === "past" && nextEdition
          ? (link(nextEdition.amendmentId) ?? {
              text: "다음 판",
              href: editionPath(nextEdition.id),
            })
          : null,
      amendment: link(edition.amendmentId),
      promulgatedAt: edition.promulgatedAt,
    },
    document: viewDocument(c, doc, edition, upTo(doc, edition)),
  };
}

// ---- 라우트용 ---------------------------------------------------------------------

export const loadCharterPage = async (today?: string) =>
  charterPageFrom(await publicCharter(today));
export const loadBylawPage = async (id: string, today?: string) =>
  bylawPageFrom(await publicCharter(today), id);
export const loadCharterHistory = async (today?: string) =>
  historyFrom(await publicCharter(today));
export const loadAmendment = async (id: string, today?: string) =>
  amendmentFrom(await publicCharter(today), id);
export const loadEdition = async (id: string, today?: string) =>
  editionFrom(await publicCharter(today), id);
