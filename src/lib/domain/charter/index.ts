/**
 * 회칙·세칙 도메인 (docs/specs/2026-12-19-charter-db-design.md). 순수 함수만 —
 * 저장·권한은 server/services/charter.ts, 저장 모양은 server/data/schemas/charter.ts.
 */
export * from "./types.ts";
export * from "./structure.ts";
export * from "./numbering.ts";
export * from "./refs.ts";
export * from "./editions.ts";
export * from "./diff.ts";
export * from "./history.ts";
export * from "./legacy-view.ts";
