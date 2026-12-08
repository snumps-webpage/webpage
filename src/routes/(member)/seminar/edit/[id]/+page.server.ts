import { fail, redirect } from "@sveltejs/kit";
import { ensureSession, handleUserAction } from "$lib/server/auth-guards";
import { getTable } from "$lib/server/data/tables";
import { getDirectoryIndex } from "$lib/server/data/directory";
import { assertSpeakerReferences } from "$lib/server/services/speakers";
import {
  updateSeminarRequest,
  withdrawSeminarRequest,
} from "$lib/server/services/seminar-requests";
import { AppError } from "$lib/server/core/errors";
import { seminarRequestView } from "$lib/server/data/views";
import { parseGoogleName } from "$lib/utils";
import { proposalTerm } from "$lib/domain/term";
import { formText } from "$lib/domain/form-data";
import {
  seminarTimingOptions,
  validateSeminarRequestForm,
} from "$lib/domain/seminars";
import type { PageServerLoad, Actions } from "./$types";

export const load: PageServerLoad = async ({ locals, params, url }) => {
  const session = await ensureSession(locals, url);

  const request = (await getTable("seminar-requests")).find(
    (r) => r.id === params.id,
  );
  if (!request || request.status !== "pending") throw redirect(302, "/");

  // Own requests only (admins may inspect).
  if (
    request.requesterId !== locals.member?.memberId &&
    !locals.member?.isAdmin
  ) {
    throw redirect(302, "/");
  }

  // 이 신청이 이미 고른 연사만 보낸다 — 회원 검색은 /api/people/search.
  // 이메일·약력은 신청자가 이 신청에 직접 적은 값이다.
  const directory = await getDirectoryIndex();
  const presenters = request.presenterIds.map((id) => ({
    id,
    name: directory.get(id)?.name ?? "알 수 없음",
    detail: directory.get(id)?.department ?? "",
    email: request.presenterEmails[id] ?? "",
  }));

  return {
    user: session.user,
    actualName: locals.member?.name || parseGoogleName(session.user.name).name,
    timingOptions: seminarTimingOptions(
      proposalTerm(new Date()),
      request.preferredTiming,
    ),
    request: seminarRequestView(request),
    presenters,
    externals: request.externalSpeakers,
  };
};

export const actions: Actions = {
  update: async ({ request, locals, params }) => {
    return handleUserAction(locals, async () => {
      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");

      const data = await request.formData();
      const parsed = validateSeminarRequestForm(data);
      if (!parsed.success) return fail(400, parsed.failure);
      const { attachmentUrl, ...fields } = parsed.data;
      // 폼 검사는 형식만 본다 — 가리키는 회원·명단 연사가 실제로 있는지는 여기서.
      await assertSpeakerReferences(
        fields.presenterIds,
        fields.externalSpeakers,
      );

      await updateSeminarRequest(
        params.id,
        { memberId: member.memberId, isAdmin: member.isAdmin },
        { ...fields, attachment: attachmentUrl },
        formText(data, "posterPendingKey"),
      );
    });
  },

  /** §5-2 ?/withdraw — the requester retracts a pending proposal. */
  withdraw: async ({ locals, params }) => {
    return handleUserAction(locals, async () => {
      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");
      await withdrawSeminarRequest(params.id, member.memberId);
      throw redirect(303, "/");
    });
  },
};
