import { requireActor } from "$lib/server/auth-guards";
import { ensureOrganizer, handleUserAction } from "$lib/server/auth-guards";
import { httpGuard } from "$lib/server/core/http";
import {
  getAttendanceSheet,
  saveStudyAttendance,
} from "$lib/server/services/studies";
import type { PageServerLoad } from "./$types";

/** STU-05: session×participant attendance sheet for the organizer. */
export const load: PageServerLoad = async ({ locals, params }) => {
  const study = await httpGuard(() =>
    ensureOrganizer(params.id, locals.member!.memberId),
  );
  const sheet = await getAttendanceSheet(study);
  return { studyId: study.id, studyTitle: study.title, ...sheet };
};

export const actions = {
  saveAttendance: async ({
    request,
    locals,
    params,
  }: {
    request: Request;
    locals: App.Locals;
    params: { id: string };
  }) => {
    const data = await request.formData();
    return handleUserAction(locals, async () => {
      await ensureOrganizer(params.id, locals.member!.memberId);
      await saveStudyAttendance(
        params.id,
        data.get("eventId") as string,
        (data.getAll("attendeeIds") as string[]).filter(Boolean),
        await requireActor(locals),
      );
      return {};
    });
  },
};
