/**
 * 회칙 이관 — 두 원본 docx에서 DB 시드 마이그레이션을 만들고 원문과 대조한다
 * (docs/specs/2026-12-19-charter-db-design.md §5).
 *
 *   node scripts/ops/ops-charter-import.ts            # 대조만: 시드 파일이 원본과 같은가
 *   node scripts/ops/ops-charter-import.ts --write    # 시드 파일을 다시 쓴다
 *   node scripts/ops/ops-charter-import.ts --verify-git c4be05a
 *       # 개정 전 판이 그 커밋의 charter-text.ts(개정 전 게시본)와 글자까지 같은가
 *
 * 개정 후 판이 코드 게시본의 마지막 모습(charter-text-2026-12-19.json — 공개 화면이
 * DB로 옮겨 가며 지운 charter-text.ts의 CHARTER·CHARTER_ADDENDA를 뜬 것)과 같은지는
 * 언제나 본다. 아무 DB에도
 * 쓰지 않는다 — 시드는 마이그레이션으로 적용된다(release-prod.sh).
 * node 24가 타입만 지우고 돌린다(빌드·tsx 없음). 어느 폴더에서 돌려도 된다.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  toLegacyView,
  type AddendumBlock,
  type CharterNode,
} from "../../src/lib/domain/charter/index.ts";
import {
  buildCharterSeed,
  SEED_MIGRATION,
  seedSql,
} from "./lib-charter-docx.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const BEFORE_DOCX = "docs/charter/history/수문연_회칙_2026-12-19_개정전.docx";
const AFTER_DOCX = "docs/charter/수문연_최종_회칙.docx";
/** 옛 코드 게시본 — 지금은 git 이력에만 있다(--verify-git이 그 커밋에서 꺼낸다) */
const CHARTER_TEXT = "src/routes/(public)/about/charter/charter-text.ts";
/** 지우기 전 마지막 charter-text.ts(2026-12-19 개정본)를 JSON으로 뜬 것 */
const LAST_PUBLISHED = "scripts/ops/charter-text-2026-12-19.json";

const args = process.argv.slice(2);
const WRITE = args.includes("--write");
const gitAt = args.indexOf("--verify-git");
const GIT_REF = gitAt === -1 ? null : args[gitAt + 1];
if (gitAt !== -1 && !/^[0-9a-f]{7,40}$/.test(GIT_REF ?? "")) {
  console.error("사용: --verify-git <커밋 해시>");
  process.exit(2);
}

const read = (rel: string) => readFileSync(join(ROOT, rel));
const seed = buildCharterSeed(read(BEFORE_DOCX), read(AFTER_DOCX));
type Edition = { id: string; body: CharterNode[]; addenda: AddendumBlock[] };
const [before, after] = seed.editions as Edition[];

let failed = false;
const check = (what: string, ok: boolean) => {
  console.log(`${ok ? "같음" : "다름"}  ${what}`);
  if (!ok) failed = true;
};

/** charter-text.ts 꼴의 모듈을 불러 CHARTER·CHARTER_ADDENDA를 꺼낸다. */
async function loadCharterText(file: string) {
  const mod = (await import(pathToFileURL(file).href)) as {
    CHARTER: unknown;
    CHARTER_ADDENDA?: unknown;
  };
  return { chapters: mod.CHARTER, addenda: mod.CHARTER_ADDENDA ?? [] };
}

const afterView = toLegacyView(after.body, after.addenda);
const lastPublished = JSON.parse(read(LAST_PUBLISHED).toString("utf8"));
check(
  `개정 후 원본 → ${LAST_PUBLISHED}`,
  isDeepStrictEqual(afterView, lastPublished),
);

if (GIT_REF) {
  const text = execFileSync("git", ["show", `${GIT_REF}:${CHARTER_TEXT}`], {
    cwd: ROOT,
    encoding: "utf8",
  });
  const dir = mkdtempSync(join(tmpdir(), "charter-text-"));
  try {
    const file = join(dir, "charter-text.ts");
    writeFileSync(file, text);
    const old = await loadCharterText(file);
    check(
      `개정 전 원본 → ${GIT_REF}:${CHARTER_TEXT}`,
      isDeepStrictEqual(toLegacyView(before.body, before.addenda), old),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fresh = seedSql(seed);
const seedFile = join(ROOT, SEED_MIGRATION);
if (WRITE) {
  writeFileSync(seedFile, fresh);
  console.log(`썼다  ${SEED_MIGRATION}`);
} else {
  let committed = "";
  try {
    committed = readFileSync(seedFile, "utf8");
  } catch {
    // 없으면 다름으로 보고한다
  }
  check(`시드 ${SEED_MIGRATION}`, committed === fresh);
}

const added = seed.mapping.filter((m) => m.before === null);
const moved = seed.mapping.filter(
  (m) => m.before !== null && m.before !== m.after,
);
console.log(
  `노드 ${seed.mapping.length}개: 신설 ${added.length} (${added.map((m) => m.after).join(", ")}), ` +
    `번호 바뀜 ${moved.length}`,
);
process.exit(failed ? 1 : 0);
