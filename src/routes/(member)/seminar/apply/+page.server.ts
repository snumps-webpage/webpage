import { fail } from "@sveltejs/kit";
import { ensureSession, handleUserAction } from "$lib/server/auth-guards";
import { submitSeminarRequest } from "$lib/server/services/seminar-requests";
import { getMemberById } from "$lib/server/data/repos";
import { assertSpeakerReferences } from "$lib/server/services/speakers";
import { AppError } from "$lib/server/core/errors";
import { parseGoogleName } from "$lib/utils";
import { proposalTerm } from "$lib/domain/term";
import { formText } from "$lib/domain/form-data";
import {
  seminarTimingOptions,
  validateSeminarRequestForm,
} from "$lib/domain/seminars";
import type { PageServerLoad, Actions } from "./$types";
import { sendSeminarApplicationNotification } from "$lib/server/mail";

export const load: PageServerLoad = async ({ locals, url }) => {
  const session = await ensureSession(locals, url);
  const member = locals.member;
  const self = member ? await getMemberById(member.memberId) : null;

  return {
    user: session.user,
    actualName: member?.name || parseGoogleName(session.user.name).name,
    // 신청자가 기본 발표자다(지울 수 있다). 연락 이메일은 로그인 주소로
    // 채워 두고 고치게 한다 — 다른 회원의 주소는 화면에 보내지 않는다.
    initialPresenters: member
      ? [
          {
            id: member.memberId,
            name: member.name,
            detail: self?.department ?? "",
            email: session.user.email ?? "",
          },
        ]
      : [],
    timingOptions: seminarTimingOptions(proposalTerm(new Date())),
  };
};

export const actions: Actions = {
  default: async ({ request, locals }) => {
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

      await submitSeminarRequest({
        ...fields,
        attachment: attachmentUrl,
        posterPendingKey: formText(data, "posterPendingKey"),
        requesterId: member.memberId,
      });

      await sendSeminarApplicationNotification(member.name, fields.title);
    });
  },
};
