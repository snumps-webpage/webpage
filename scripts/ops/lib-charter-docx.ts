/**
 * 회칙 docx → 본문 트리 → DB 시드 (docs/specs/2026-12-19-charter-db-design.md §5).
 * ops-charter-import.ts의 순수 부분 — 부작용이 없어 테스트가 직접 부른다
 * (src/lib/server/data/charter-import.test.ts).
 *
 * docx는 믿지 않는 입력으로 다룬다: zip은 여기서 직접 읽고(압축 해제 크기 상한,
 * 암호화·zip64 거부, CRC 확인), word/document.xml 하나만 꺼낸다. XML은 아는
 * 태그만 허용하고 모르는 태그(변경 추적 w:del 등)가 있으면 멈춘다. 어떤 내용도
 * 실행하지 않는다.
 *
 * 단락 규칙은 `charter-text.ts`를 만든 변환과 같다(docs/charter/README.md):
 *   - 단락 글은 w:t를 이은 것, 공백은 한 칸으로 줄이고 앞뒤를 자른다
 *   - "제N장 제목" 또는 Title 스타일 → 장, "부칙" → 이후는 부칙
 *   - "제N조 (제목)" → 조, "①…" → 항, numPr 단락 → 번호 있는 호,
 *     "- " → 번호 없는 호(개정 전 제17조 ①), 그 밖의 글 → 항 없는 조의 본문
 *
 * `$lib` 별칭은 vite 밖에서 깨지므로 도메인 모듈을 상대 경로(.ts)로 부른다 —
 * `node scripts/ops/ops-charter-import.ts`가 타입만 지우고 그대로 돈다.
 */
import { createHash } from "node:crypto";
import { crc32, inflateRawSync } from "node:zlib";
import {
  indexDocument,
  uncircled,
  walk,
  type AddendumBlock,
  type CharterNode,
  type NodeInfo,
  type Segment,
} from "../../src/lib/domain/charter/index.ts";

// ---- zip --------------------------------------------------------------------

const DOCUMENT_XML_MAX = 5 * 1024 * 1024;

/** zip 안의 파일 하나. 없거나 형식이 이상하면 오류. */
export function readZipEntry(
  zip: Uint8Array,
  name: string,
  maxBytes = DOCUMENT_XML_MAX,
): Buffer {
  const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  const fail = (why: string): never => {
    throw new Error(`zip: ${why}`);
  };
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) fail("끝 레코드가 없다");
  const entries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  let at = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || at === 0xffffffff) fail("zip64는 받지 않는다");
  if (at + cdSize > eocd) fail("중앙 디렉터리가 범위를 벗어난다");
  for (let e = 0; e < entries; e++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) fail("중앙 디렉터리가 깨졌다");
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const compSize = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const entryName = buf.toString("utf8", at + 46, at + 46 + nameLen);
    at += 46 + nameLen + extraLen + commentLen;
    if (entryName !== name) continue;
    if (flags & 1) fail(`${name}: 암호화돼 있다`);
    if (size > maxBytes) fail(`${name}: ${size}바이트 — 상한 ${maxBytes}`);
    if (buf.readUInt32LE(local) !== 0x04034b50) fail("로컬 헤더가 깨졌다");
    const start =
      local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + compSize > buf.length) fail("데이터가 파일 밖이다");
    const raw = buf.subarray(start, start + compSize);
    const out =
      method === 0
        ? Buffer.from(raw)
        : method === 8
          ? inflateRawSync(raw, { maxOutputLength: maxBytes })
          : fail(`${name}: 압축 방식 ${method}`);
    if (out.length !== size) fail(`${name}: 크기가 맞지 않는다`);
    if (crc32(out) !== crc) fail(`${name}: CRC가 맞지 않는다`);
    return out;
  }
  return fail(`${name}이 없다`);
}

// ---- word/document.xml → 단락 -------------------------------------------------

export interface DocxParagraph {
  /** 공백 정규화 전 */
  raw: string;
  /** 공백을 한 칸으로 줄이고 앞뒤를 자른 글 */
  text: string;
  /** numPr 단락(자동 번호) */
  numbered: boolean;
  style: string | null;
}

/** 허용하는 WordprocessingML 요소(w: 접두사). 이 밖의 것은 오류. */
const KNOWN_TAGS = new Set(
  (
    "body p pPr r rPr rFonts rtl sz szCs t tab tabs br spacing ind numPr numId ilvl " +
    "pStyle bookmarkStart bookmarkEnd b bCs i iCs u color jc lang highlight " +
    "sectPr pgSz pgMar pgNumType cols docGrid keepNext keepLines"
  ).split(" "),
);

const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e[0] === "#")
      return String.fromCodePoint(
        e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
      );
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[e]!;
  });

export const normalizeSpace = (s: string) => s.replace(/\s+/g, " ").trim();

export function docxParagraphs(xml: string): DocxParagraph[] {
  const open = xml.indexOf("<w:body>");
  const close = xml.lastIndexOf("</w:body>");
  if (open < 0 || close < open) throw new Error("docx: w:body가 없다");
  const body = xml.slice(open, close + "</w:body>".length);
  const out: DocxParagraph[] = [];
  let para: (DocxParagraph & { inRun: number; inText: boolean }) | null = null;
  const token =
    /<(\/?)([A-Za-z][\w.-]*):([\w.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)|</g;
  for (const m of body.matchAll(token)) {
    const [whole, closing, prefix, local, attrs, selfClosing, chars] = m;
    if (chars !== undefined) {
      if (para?.inText) para.raw += decodeEntities(chars);
      else if (chars.trim() !== "")
        throw new Error(
          `docx: w:t 밖의 글 ${JSON.stringify(chars.slice(0, 20))}`,
        );
      continue;
    }
    if (whole === "<") throw new Error("docx: 깨진 태그");
    if (prefix !== "w" || !KNOWN_TAGS.has(local))
      throw new Error(`docx: 모르는 요소 <${prefix}:${local}>`);
    if (local === "p") {
      if (closing) {
        if (!para) throw new Error("docx: 짝 없는 </w:p>");
        out.push({
          raw: para.raw,
          text: normalizeSpace(para.raw),
          numbered: para.numbered,
          style: para.style,
        });
        para = null;
      } else {
        if (para) throw new Error("docx: 단락 안의 단락");
        if (selfClosing)
          out.push({ raw: "", text: "", numbered: false, style: null });
        else
          para = {
            raw: "",
            text: "",
            numbered: false,
            style: null,
            inRun: 0,
            inText: false,
          };
      }
      continue;
    }
    if (!para) continue; // sectPr 등 단락 밖
    if (local === "r" && !selfClosing) para.inRun += closing ? -1 : 1;
    else if (local === "t" && !selfClosing) para.inText = !closing;
    else if ((local === "tab" || local === "br") && para.inRun > 0)
      para.raw += local === "tab" ? "\t" : "\n";
    else if (local === "numPr" && !closing) para.numbered = true;
    else if (local === "ilvl" && !/w:val="0"/.test(attrs))
      throw new Error("docx: 2단계 이상의 번호 목록은 다루지 않는다");
    else if (local === "pStyle")
      para.style = /w:val="([^"]*)"/.exec(attrs)?.[1] ?? null;
  }
  if (para) throw new Error("docx: 닫히지 않은 단락");
  return out;
}

// ---- 단락 → 트리 ----------------------------------------------------------------

/** 글이 아직 평문인 트리 — 경로(path)가 id 대신이다. */
export interface RawNode {
  kind: CharterNode["kind"];
  title?: string;
  unnumbered?: true;
  text: string;
  children: RawNode[];
}

export interface RawCharter {
  body: RawNode[];
  addendum: RawNode[];
}

const CHAPTER = /^제(\d+)장\s*(.+)$/;
const ARTICLE = /^제(\d+)조\s*\((.+)\)$/;

export function parseCharter(paragraphs: readonly DocxParagraph[]): RawCharter {
  const doc: RawCharter = { body: [], addendum: [] };
  let inAddendum = false;
  let chapter: RawNode | null = null;
  let article: RawNode | null = null;
  let articleNo = 0;
  const fail = (p: DocxParagraph, why: string): never => {
    throw new Error(`회칙 단락 ${JSON.stringify(p.text)}: ${why}`);
  };
  const itemParent = (p: DocxParagraph) => {
    if (!article) return fail(p, "조 밖의 호");
    const last = article.children[article.children.length - 1];
    return last?.kind === "paragraph" ? last : article;
  };
  for (const p of paragraphs) {
    const text = p.text;
    if (text === "") continue;
    if (text === "부칙") {
      if (inAddendum) fail(p, "부칙이 두 번");
      inAddendum = true;
      chapter = null;
      article = null;
      articleNo = 0;
      continue;
    }
    const ch = CHAPTER.exec(text);
    if (ch || p.style === "Title") {
      if (!ch || inAddendum) fail(p, "장 제목 형식이 아니다");
      if (Number(ch![1]) !== doc.body.length + 1)
        fail(p, "장 번호가 순서와 다르다");
      chapter = {
        kind: "chapter",
        title: ch![2].trim(),
        text: "",
        children: [],
      };
      doc.body.push(chapter);
      article = null;
      continue;
    }
    const ar = ARTICLE.exec(text);
    if (ar) {
      articleNo += 1;
      if (Number(ar[1]) !== articleNo) fail(p, "조 번호가 순서와 다르다");
      article = {
        kind: "article",
        title: ar[2].trim(),
        text: "",
        children: [],
      };
      if (inAddendum) doc.addendum.push(article);
      else if (!chapter) fail(p, "장 밖의 조");
      else chapter.children.push(article);
      continue;
    }
    if (!article) fail(p, "조 밖의 글");
    const label = uncircled(text[0]);
    if (label !== null) {
      const paragraphs = article!.children.filter(
        (c) => c.kind === "paragraph",
      );
      if (label !== paragraphs.length + 1) fail(p, "항 번호가 순서와 다르다");
      if (
        article!.text !== "" ||
        paragraphs.length !== article!.children.length
      )
        fail(p, "조의 글이나 호 뒤에 항");
      article!.children.push({
        kind: "paragraph",
        text: text.slice(1).trim(),
        children: [],
      });
      continue;
    }
    if (p.numbered) {
      itemParent(p).children.push({ kind: "item", text, children: [] });
      continue;
    }
    if (text.startsWith("- ")) {
      itemParent(p).children.push({
        kind: "item",
        unnumbered: true,
        text: text.slice(2).trim(),
        children: [],
      });
      continue;
    }
    if (article!.text !== "" || article!.children.length > 0)
      fail(p, "조의 본문이 두 단락");
    article!.text = text;
  }
  return doc;
}

export const parseCharterDocx = (docx: Uint8Array): RawCharter =>
  parseCharter(
    docxParagraphs(readZipEntry(docx, "word/document.xml").toString("utf8")),
  );

// ---- 두 판의 짝짓기 ---------------------------------------------------------------

/** 경로: 본문 "b/2/0/1"(장·조·항 위치), 부칙 "a/0". */
type Path = string;

function* rawWalk(
  nodes: readonly RawNode[],
  path: Path,
): Generator<[Path, RawNode, RawNode | null]> {
  for (const [i, n] of nodes.entries()) {
    const here = `${path}/${i}`;
    yield [here, n, null];
    for (const [p, c] of rawWalk(n.children, here)) yield [p, c, n];
  }
}

const bigrams = (s: string) => {
  const t = s.replace(/\s/g, "");
  const out = new Map<string, number>();
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    out.set(g, (out.get(g) ?? 0) + 1);
  }
  return out;
};

/** 글자 쌍(bigram) Dice 계수, 0..1 */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const x = bigrams(a);
  const y = bigrams(b);
  let common = 0;
  let total = 0;
  for (const [g, n] of x) {
    common += Math.min(n, y.get(g) ?? 0);
    total += n;
  }
  for (const n of y.values()) total += n;
  return total === 0 ? 0 : (2 * common) / total;
}

const subtreeText = (n: RawNode): string =>
  [n.title ?? "", n.text, ...n.children.map(subtreeText)].join(" ");

export const ARTICLE_MATCH_MIN = 0.6;
export const CHILD_MATCH_MIN = 0.5;

/**
 * 새 판의 경로 → 짝인 옛 판의 경로(없으면 신설). 장은 제목으로, 조는 같은
 * 장 안에서 같은 제목(하나뿐일 때) 또는 글이 가장 비슷한 것으로, 항·호는
 * 짝인 부모 아래에서 글이 가장 비슷한 것으로 짝짓는다.
 */
export function matchEditions(
  before: RawCharter,
  after: RawCharter,
): Map<Path, Path | null> {
  const out = new Map<Path, Path | null>();
  const used = new Set<Path>();
  const pick = (
    candidates: [Path, RawNode][],
    node: RawNode,
    min: number,
    sameTitle: boolean,
  ): Path | null => {
    const free = candidates.filter(
      ([p, c]) => !used.has(p) && c.kind === node.kind,
    );
    if (sameTitle) {
      const titled = free.filter(([, c]) => c.title === node.title);
      if (titled.length === 1) return titled[0][0];
    }
    let best: Path | null = null;
    let score = min;
    for (const [p, c] of free) {
      const s = similarity(subtreeText(c), subtreeText(node));
      if (s >= score) [best, score] = [p, s];
    }
    return best;
  };
  const children = (nodes: RawNode[], path: Path): [Path, RawNode][] =>
    nodes.map((n, i) => [`${path}/${i}`, n]);
  // 먼저 확실한 짝(조는 같은 제목, 항·호는 같은 글)을 잡고, 남은 것을 비슷한
  // 글로 짝짓는다 — 신설 조가 앞에 있어도 기존 조의 짝을 빼앗지 않게.
  const matchChildren = (
    oldPath: Path,
    oldNode: RawNode,
    newPath: Path,
    newNode: RawNode,
  ) => {
    const candidates = children(oldNode.children, oldPath);
    const found = new Map<number, Path | null>();
    newNode.children.forEach((c, i) => {
      const exact = candidates.filter(
        ([p, o]) =>
          !used.has(p) &&
          o.kind === c.kind &&
          (c.kind === "article" ? o.title === c.title : o.text === c.text),
      );
      if (exact.length === 1) {
        found.set(i, exact[0][0]);
        used.add(exact[0][0]);
      }
    });
    newNode.children.forEach((c, i) => {
      if (found.has(i)) return;
      const m = pick(
        candidates,
        c,
        c.kind === "article" ? ARTICLE_MATCH_MIN : CHILD_MATCH_MIN,
        false,
      );
      if (m !== null) used.add(m);
      found.set(i, m);
    });
    newNode.children.forEach((c, i) => {
      const cp = `${newPath}/${i}`;
      const m = found.get(i)!;
      out.set(cp, m);
      if (m === null)
        for (const [p] of rawWalk(c.children, cp)) out.set(p, null);
      else matchChildren(m, nodeAt(before, m), cp, c);
    });
  };

  after.body.forEach((ch, i) => {
    const path = `b/${i}`;
    const m = pick(children(before.body, "b"), ch, 1, true);
    out.set(path, m);
    if (m === null) {
      for (const [p] of rawWalk(ch.children, path)) out.set(p, null);
      return;
    }
    used.add(m);
    matchChildren(m, nodeAt(before, m), path, ch);
  });
  // 부칙은 개정안마다 새로 생긴다 — 옛 판에 부칙이 있으면 그대로 짝짓지 않는다.
  for (const [p] of rawWalk(after.addendum, "a")) out.set(p, null);
  return out;
}

function nodeAt(doc: RawCharter, path: Path): RawNode {
  const [root, ...rest] = path.split("/");
  let nodes = root === "b" ? doc.body : doc.addendum;
  let node: RawNode | undefined;
  for (const i of rest) {
    node = nodes[Number(i)];
    if (!node) throw new Error(`경로 ${path}가 없다`);
    nodes = node.children;
  }
  return node!;
}

// ---- 노드 id·참조 ------------------------------------------------------------------

/** 이관 노드의 id — 판과 경로에서 정해지는 12자리(같은 입력이면 같은 id). */
export const importedNodeId = (edition: string, path: Path) =>
  "n" +
  createHash("sha256")
    .update(`charter:${edition}:${path}`)
    .digest("hex")
    .slice(0, 11);

/**
 * 원문이 가리키는 번호가 의도한 조문과 다른 참조 — 그 판의 글자를 지키기 위해
 * 참조로 바꾸지 않고 평문으로 둔다(번호 그대로 링크하면 엉뚱한 조로 간다).
 * 둘 다 2026-12-19 개정에서 바로잡혔다:
 *   - 개정 전 제17조 ③ "제11조 1항" — 뜻은 임기(개정 전 제10조 ①), 글자는 의무(제11조)
 *   - 개정 전 제23조 "제13조" — 뜻은 구성 및 의결(개정 전 제22조), 글자는 출마(제13조)
 * 목록의 항목이 실제로 쓰이지 않으면 오류다(원문이 바뀌었는데 목록이 남지 않도록).
 */
export interface LiteralRef {
  edition: string;
  /** 참조가 든 노드의 위치("제17조 ③") */
  in: string;
  text: string;
}
export const LITERAL_REFS: readonly LiteralRef[] = [
  { edition: "e1", in: "제17조 ③", text: "제11조 1항" },
  { edition: "e1", in: "제23조", text: "제13조" },
];

const REF_PATTERN = /제(\d+)조 (\d+)항|제(\d+)조|제(\d+)장|제(\d+)항/g;

const citation = (info: NodeInfo, index: ReadonlyMap<string, NodeInfo>) => {
  const parts: string[] = [];
  for (let cur: NodeInfo | undefined = info; cur;) {
    parts.unshift(cur.label);
    if (cur.kind === "article" || cur.kind === "chapter") break;
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return parts.join(" ");
};

/**
 * 평문의 "제16조", "제11조 1항", "제4장", "제1항"을 그 판의 노드를 가리키는
 * 참조로 바꾼다. 번호에 맞는 노드가 없으면 오류(조용히 평문으로 두지 않는다).
 */
export function linkRefs(
  text: string,
  at: NodeInfo,
  index: ReadonlyMap<string, NodeInfo>,
  literal: (where: string, text: string) => boolean,
): Segment[] {
  const find = (pred: (i: NodeInfo) => boolean, what: string) => {
    const hits = [...index.values()].filter(
      (i) => i.addendumBlock === null && pred(i),
    );
    if (hits.length !== 1)
      throw new Error(`참조 ${what}의 대상이 ${hits.length}개`);
    return hits[0].node.id;
  };
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(REF_PATTERN)) {
    const [whole, a1, p1, a2, c, p2] = m;
    if (literal(citation(at, index), whole)) continue;
    let seg: Segment;
    if (a1)
      seg = {
        ref: find(
          (i) =>
            i.kind === "paragraph" &&
            i.articleNo === Number(a1) &&
            i.paragraphNo === Number(p1),
          whole,
        ),
        style: "article-paragraph",
      };
    else if (a2)
      seg = {
        ref: find(
          (i) => i.kind === "article" && i.articleNo === Number(a2),
          whole,
        ),
      };
    else if (c)
      seg = {
        ref: find(
          (i) => i.kind === "chapter" && i.chapterNo === Number(c),
          whole,
        ),
      };
    else {
      if (at.articleId === null) throw new Error(`${whole}: 조 밖의 항 참조`);
      seg = {
        ref: find(
          (i) =>
            i.kind === "paragraph" &&
            i.articleId === at.articleId &&
            i.paragraphNo === Number(p2),
          whole,
        ),
        style: "paragraph",
      };
    }
    if (m.index! > last) out.push({ t: text.slice(last, m.index) });
    out.push(seg);
    last = m.index! + whole.length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

/** 경로 → id를 붙여 저장 형식의 트리로 바꾸고 참조를 잇는다. */
export function buildEdition(
  raw: RawCharter,
  idOf: (path: Path) => string,
  edition: string,
): { body: CharterNode[]; addendum: CharterNode[]; literalUsed: LiteralRef[] } {
  const convert = (nodes: RawNode[], path: Path): CharterNode[] =>
    nodes.map((n, i) => {
      const here = `${path}/${i}`;
      return {
        id: idOf(here),
        kind: n.kind,
        ...(n.title !== undefined ? { title: n.title } : {}),
        ...(n.unnumbered ? { unnumbered: true as const } : {}),
        // 참조는 아래에서 잇는다 — 먼저 번호를 계산할 수 있게 평문으로 둔다
        text: n.text === "" ? [] : [{ t: n.text }],
        children: convert(n.children, here),
      };
    });
  const body = convert(raw.body, "b");
  const addendum = convert(raw.addendum, "a");
  const blocks: AddendumBlock[] = addendum.length
    ? [{ amendmentId: null, nodes: addendum }]
    : [];
  const index = indexDocument(body, blocks);
  const used: LiteralRef[] = [];
  const literal = (where: string, text: string) => {
    const hit = LITERAL_REFS.find(
      (l) => l.edition === edition && l.in === where && l.text === text,
    );
    if (hit) used.push(hit);
    return hit !== undefined;
  };
  for (const n of [...walk(body), ...walk(addendum)])
    if (n.text.length === 1 && "t" in n.text[0])
      n.text = linkRefs(n.text[0].t, index.get(n.id)!, index, literal);
  return { body, addendum, literalUsed: used };
}

// ---- 시드 -------------------------------------------------------------------------

export const CHARTER_DOCUMENT_ID = "charter";
export const EDITION_BEFORE_ID = "charter-e1";
export const EDITION_AFTER_ID = "charter-e2";
export const AMENDMENT_2026_12_19_ID = "charter-a-2026-12-19";

export interface CharterSeed {
  documents: unknown[];
  editions: unknown[];
  amendments: unknown[];
  /** 개정 후 노드 → 개정 전 노드(같은 id). 신설이면 before가 null */
  mapping: { id: string; after: string; before: string | null }[];
}

/**
 * 두 원본 → 문서 1개, 판 2개(개정 전 = 이관 최초 판, 개정 후), 개정안 1개
 * (2026-12-19 일부개정, 부칙 제1조). 모르는 날짜·발의 기구·개정 이유는 null이다
 * (관리자 화면에서 채운다 — 설계 §7).
 */
export function buildCharterSeed(
  beforeDocx: Uint8Array,
  afterDocx: Uint8Array,
): CharterSeed {
  const before = parseCharterDocx(beforeDocx);
  const after = parseCharterDocx(afterDocx);
  if (before.addendum.length > 0) throw new Error("개정 전 원본에 부칙이 있다");
  const match = matchEditions(before, after);
  const e1 = buildEdition(before, (p) => importedNodeId("e1", p), "e1");
  const e2 = buildEdition(
    after,
    (p) => {
      const m = match.get(p);
      if (m === undefined) throw new Error(`짝짓지 않은 경로 ${p}`);
      return m === null ? importedNodeId("e2", p) : importedNodeId("e1", m);
    },
    "e2",
  );
  const used = [...e1.literalUsed, ...e2.literalUsed];
  for (const l of LITERAL_REFS)
    if (!used.includes(l))
      throw new Error(`평문으로 둘 참조 ${l.in} "${l.text}"가 원문에 없다`);

  const e1List = [...walk(e1.body)].map((n) => n.id);
  const e2List = [...walk(e2.body), ...walk(e2.addendum)].map((n) => n.id);
  const e1Ids = new Set(e1List);
  const fresh = [...match].filter(([, m]) => m === null).map(([p]) => p);
  if (
    e1Ids.size !== e1List.length ||
    new Set(e2List).size !== e2List.length ||
    fresh.some((p) => e1Ids.has(importedNodeId("e2", p)))
  )
    throw new Error("노드 id가 겹친다");

  const e1Index = indexDocument(e1.body);
  const e2Index = indexDocument(e2.body);
  const mapping = [...walk(e2.body)].map((n) => ({
    id: n.id,
    after: citation(e2Index.get(n.id)!, e2Index),
    before: e1Ids.has(n.id) ? citation(e1Index.get(n.id)!, e1Index) : null,
  }));

  const addenda: AddendumBlock[] = [
    { amendmentId: AMENDMENT_2026_12_19_ID, nodes: e2.addendum },
  ];
  return {
    documents: [
      {
        id: CHARTER_DOCUMENT_ID,
        kind: "charter",
        title: "회칙",
        basisNodeId: null,
        order: 0,
      },
    ],
    editions: [
      {
        id: EDITION_BEFORE_ID,
        documentId: CHARTER_DOCUMENT_ID,
        amendmentId: null,
        promulgatedAt: null,
        effectiveAt: null,
        body: e1.body,
        addenda: [],
      },
      {
        id: EDITION_AFTER_ID,
        documentId: CHARTER_DOCUMENT_ID,
        amendmentId: AMENDMENT_2026_12_19_ID,
        promulgatedAt: null,
        effectiveAt: null,
        body: e2.body,
        addenda,
      },
    ],
    amendments: [
      {
        id: AMENDMENT_2026_12_19_ID,
        title: "2026-12-19 개정",
        kind: "partial",
        status: "promulgated",
        reason: null,
        proposedBy: null,
        proposedAt: null,
        resolvedAt: null,
        drafts: [
          {
            documentId: CHARTER_DOCUMENT_ID,
            baseEditionId: EDITION_BEFORE_ID,
            newDocument: null,
            body: e2.body,
            addendum: e2.addendum,
          },
        ],
        promulgatedBy: null,
        promulgatedAt: null,
        effectiveAt: null,
        editionIds: [EDITION_AFTER_ID],
        createdAt: null,
        updatedAt: null,
        withdrawnAt: null,
      },
    ],
    mapping,
  };
}

export const SEED_MIGRATION =
  "supabase/migrations/20261219000100_charter_seed.sql";

/** 시드 마이그레이션 본문 — 세 표가 모두 비었을 때만 넣는다(다시 돌려도 안전). */
export function seedSql(seed: CharterSeed): string {
  const json = (rows: unknown[]) => {
    const s = JSON.stringify(rows);
    if (s.includes("$json$")) throw new Error("시드에 $json$이 들어 있다");
    return `$json$${s}$json$::jsonb`;
  };
  return `-- ============================================================================
-- 20261219000100_charter_seed.sql — 회칙 이관 시드 (docs/specs/2026-12-19-charter-db-design.md §5)
--
-- 생성 파일: node scripts/ops/ops-charter-import.ts --write 가 두 원본 docx에서
-- 만든다. 손으로 고치지 않는다(charter-import.test.ts가 원본과 대조한다).
--
-- charter-documents·charter-editions·charter-amendments가 모두 비었을 때만
-- 넣는다. 하나라도 행이 있으면 아무것도 하지 않는다 — 다시 돌려도 안전하다
-- (release-prod.sh BACKFILLS).
--   문서 charter(회칙) · 판 charter-e1(개정 전, 이관 최초 판) ·
--   개정안 charter-a-2026-12-19(일부개정, 부칙 제1조) → 판 charter-e2
-- 모르는 날짜·발의 기구·개정 이유는 null(관리자 화면에서 채운다).
-- ============================================================================

do $seed$
begin
  perform app_lock(array['charter-amendments', 'charter-documents', 'charter-editions']);
  if jsonb_array_length(app_rows('charter-documents')) = 0
     and jsonb_array_length(app_rows('charter-editions')) = 0
     and jsonb_array_length(app_rows('charter-amendments')) = 0 then
    perform app_put('charter-documents', ${json(seed.documents)});
    perform app_put('charter-editions', ${json(seed.editions)});
    perform app_put('charter-amendments', ${json(seed.amendments)});
  end if;
end $seed$;
`;
}
