import { AppError } from "$lib/server/core/errors";
import { nowKstIso } from "$lib/server/core/time";
import { getTable, mutate } from "$lib/server/data/tables";
import type { ExternalSpeaker } from "$lib/domain/speakers";
import type { Speaker } from "$lib/server/data/schemas";

/**
 * 외부 연사 명단(speakers)과 연사 참조 검사
 * (docs/specs/2026-11-30-external-speakers-design.md 4절).
 */

/**
 * 신청이 가리키는 사람이 실제로 있는지: 회원 발표자는 운영 회원(비탈퇴),
 * 외부 연사의 명단 id는 명단에 있어야 한다. 폼 검사는 형식만 보므로 여기서
 * 막지 않으면 아무 id나 저장되고, 표시가 "알 수 없음"으로 남는다.
 */
export async function assertSpeakerReferences(
  presenterIds: readonly string[],
  externalSpeakers: readonly Pick<ExternalSpeaker, "speakerId">[],
): Promise<void> {
  const [members, speakers] = await Promise.all([
    presenterIds.length > 0 ? getTable("members") : [],
    externalSpeakers.some((s) => s.speakerId) ? getTable("speakers") : [],
  ]);
  const operating = new Set(
    members.filter((m) => m.status !== "withdrawn").map((m) => m.id),
  );
  const listed = new Set(speakers.map((s) => s.id));
  if (
    presenterIds.some((id) => !operating.has(id)) ||
    externalSpeakers.some((s) => s.speakerId && !listed.has(s.speakerId))
  )
    throw new AppError("VALIDATION_FAILED");
}

// ---- 검색 -------------------------------------------------------------------

export const SEARCH_LIMIT = 8;

export interface PersonHit {
  id: string;
  name: string;
  /** 회원은 학과, 외부 연사는 소속 */
  detail: string;
}

/** 검색어 한 번 정규화 — 대소문자·앞뒤 공백 무시. */
function matcher(query: string) {
  const q = query.trim().toLowerCase();
  return (...fields: string[]) =>
    fields.some((f) => f.toLowerCase().includes(q));
}

/** 운영 회원 검색: 이름·학과. 연락처는 돌려주지 않는다. */
export async function searchMembers(query: string): Promise<PersonHit[]> {
  const matches = matcher(query);
  const hits: PersonHit[] = [];
  for (const m of await getTable("members")) {
    if (m.status === "withdrawn" || !matches(m.name, m.department)) continue;
    hits.push({ id: m.id, name: m.name, detail: m.department });
    if (hits.length === SEARCH_LIMIT) break;
  }
  return hits;
}

/** 외부 연사 명단 검색: 이름·소속만 (D-000285, D-000290). */
export async function searchSpeakers(query: string): Promise<PersonHit[]> {
  const matches = matcher(query);
  const hits: PersonHit[] = [];
  for (const s of await getTable("speakers")) {
    if (!matches(s.name, s.affiliation)) continue;
    hits.push({ id: s.id, name: s.name, detail: s.affiliation });
    if (hits.length === SEARCH_LIMIT) break;
  }
  return hits;
}

// ---- 관리자 명단 편집 --------------------------------------------------------

export type SpeakerPatch = Pick<
  Speaker,
  "name" | "affiliation" | "bio" | "email"
>;

export async function updateSpeaker(
  id: string,
  patch: SpeakerPatch,
): Promise<void> {
  await mutate("speakers", (rows) => {
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) throw new AppError("NOT_FOUND");
    rows[idx] = { ...rows[idx], ...patch, updatedAt: nowKstIso() };
    return rows;
  });
}

/**
 * 명단에서 지운다. 세미나는 이름·소속 사본을 가지므로 표시는 그대로이고,
 * 가리키던 명단 id만 더는 찾을 수 없게 된다.
 */
export async function deleteSpeaker(id: string): Promise<void> {
  await mutate("speakers", (rows) => {
    if (!rows.some((r) => r.id === id)) throw new AppError("NOT_FOUND");
    return rows.filter((r) => r.id !== id);
  });
}
