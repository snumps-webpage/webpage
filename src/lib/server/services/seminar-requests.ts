import { AppError } from "$lib/server/core/errors";
import { forgetUnreferencedAssets } from "./asset-cleanup";
import { newId } from "$lib/server/core/id";
import { nowKstIso } from "$lib/server/core/time";
import { currentTerm } from "$lib/server/core/semester";
import { getTableFresh, mutate } from "$lib/server/data/tables";
import { callFlow, type FlowResult } from "$lib/server/data/flows";
import { withPromotedSeminarPoster } from "$lib/server/services/uploads";
import { SPEAKER_LIMITS } from "$lib/domain/speakers";
import {
  SEMINAR_TIMING_OPTIONS,
  SeminarRequestSchema,
  type SeminarRequest,
} from "$lib/server/data/schemas";

/** Seminar proposal lifecycle (API-SPEC §5-1, §5-2, §7-2). */

/** 목록 밖의 선호 시점 값은 미선택으로 정규화 (닫힌 집합 강제). */
function normalizeTiming(value: string): string {
  return (SEMINAR_TIMING_OPTIONS as readonly string[]).includes(value)
    ? value
    : "";
}

const saveWithPoster = withPromotedSeminarPoster;

export async function submitSeminarRequest(input: {
  title: string;
  description: string;
  prerequisites: string;
  duration: string;
  preferredTiming: string;
  presenterIds: string[];
  externalSpeakers?: SeminarRequest["externalSpeakers"];
  presenterEmails?: SeminarRequest["presenterEmails"];
  attachment: string;
  kind?: SeminarRequest["kind"];
  posterPendingKey?: string;
  requesterId: string;
}): Promise<SeminarRequest> {
  const {
    posterPendingKey = "",
    externalSpeakers = [],
    presenterEmails = {},
    ...rest
  } = input;
  return saveWithPoster(posterPendingKey, async (posterKey) => {
    const row: SeminarRequest = {
      id: newId(),
      ...rest,
      externalSpeakers,
      presenterEmails,
      preferredTiming: normalizeTiming(input.preferredTiming),
      posterKey,
      status: "pending",
      closedAs: null,
      kind: input.kind ?? null,
      createdAt: nowKstIso(),
    };
    await mutate("seminar-requests", (rows) => [...rows, row]);
    return row;
  });
}

export async function updateSeminarRequest(
  id: string,
  actor: { memberId: string; isAdmin: boolean },
  patch: Partial<
    Pick<
      SeminarRequest,
      | "title"
      | "description"
      | "prerequisites"
      | "duration"
      | "preferredTiming"
      | "presenterIds"
      | "externalSpeakers"
      | "presenterEmails"
      | "attachment"
      | "kind"
    >
  >,
  posterPendingKey = "",
): Promise<void> {
  // Refuse before external file effects. Recheck inside CAS as well: a
  // concurrent approval can close a request while its poster is copying.
  const authorize = (row: SeminarRequest | undefined) => {
    if (!row) throw new AppError("NOT_FOUND");
    if (row.requesterId !== actor.memberId && !actor.isAdmin)
      throw new AppError("FORBIDDEN");
    if (row.status !== "pending") throw new AppError("CONFLICT");
  };
  authorize((await getTableFresh("seminar-requests")).find((r) => r.id === id));
  const cleanPatch =
    patch.preferredTiming !== undefined
      ? { ...patch, preferredTiming: normalizeTiming(patch.preferredTiming) }
      : patch;
  let replacedPoster: string | null = null;
  await saveWithPoster(posterPendingKey, async (posterKey) => {
    const promotedPoster = posterKey || null;
    await mutate("seminar-requests", (rows) => {
      const idx = rows.findIndex((r) => r.id === id);
      if (idx === -1) throw new AppError("NOT_FOUND");
      const row = rows[idx];
      authorize(row);
      // CAS 재시도마다 다시 센다 — 진 시도의 값이 남으면 엉뚱한 키를 지운다.
      replacedPoster =
        promotedPoster !== null && row.posterKey !== promotedPoster
          ? row.posterKey || null
          : null;
      rows[idx] = {
        ...row,
        ...cleanPatch,
        ...(promotedPoster !== null ? { posterKey: promotedPoster } : {}),
      };
      return rows;
    });
  });
  // 교체된 포스터는 남겨 두면 용량과 백업만 먹는다. 승인된 세미나가 같은 키를
  // 물려받았다면 forgetAssets가 참조를 보고 건너뛴다.
  await forgetUnreferencedAssets([replacedPoster]);
}

/** §5-2 ?/withdraw — the requester's own retraction. */
export async function withdrawSeminarRequest(
  id: string,
  memberId: string,
): Promise<void> {
  await mutate("seminar-requests", (rows) => {
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) throw new AppError("NOT_FOUND");
    if (rows[idx].requesterId !== memberId) throw new AppError("FORBIDDEN");
    if (rows[idx].status !== "pending") throw new AppError("CONFLICT");
    rows[idx] = { ...rows[idx], status: "withdrawn" };
    return rows;
  });
}

/**
 * §7-2 ?/approveSeminar — 신청을 승인해 **일정 미정 세미나**를 만든다.
 *
 * activity·event·전 회원 공지는 공개 시점에 services/seminars.ts가 만든다
 * (FRONTEND-DECISIONS §3-1). 세미나 생성, 신청 상태 변경, 외부 연사의 명단
 * 등록이 한 transaction이다(flow_approve_seminar_request). 학기는 공개 때
 * 실제 일정으로 다시 정해진다.
 */
export async function approveSeminar(id: string): Promise<SeminarRequest> {
  const { request } = await callFlow<FlowResult & { request: unknown }>(
    "flow_approve_seminar_request",
    {
      id,
      seminarId: newId(),
      term: currentTerm(),
      // 새 명단 행의 id 후보 — flow는 명단에 없는 외부 연사 수만큼 쓴다
      speakerIds: Array.from({ length: SPEAKER_LIMITS.externals }, newId),
      now: nowKstIso(),
    },
  );
  return SeminarRequestSchema.parse(request);
}

/**
 * Judged on the row inside the write, not on a cached read: that refused a
 * request another instance had just taken, and "rejected" a row the store no
 * longer had without writing anything (audit LB31-5, as rejectStudy).
 */
export async function rejectSeminar(id: string): Promise<SeminarRequest> {
  let rejected: SeminarRequest | undefined;
  await mutate("seminar-requests", (rows) => {
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) throw new AppError("NOT_FOUND");
    if (rows[idx].status !== "pending") throw new AppError("CONFLICT");
    rejected = { ...rows[idx], status: "rejected" };
    rows[idx] = rejected;
    return rows;
  });
  return rejected!;
}
