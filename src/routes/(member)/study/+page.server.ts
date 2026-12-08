import { formText } from "$lib/domain/form-data";
import { compareSemesters } from "$lib/domain/semester-order";
import { handleUserAction, requireActor } from "$lib/server/auth-guards";
import { httpGuard } from "$lib/server/core/http";
import { nowKstIso } from "$lib/server/core/time";
import { getDirectoryIndex } from "$lib/server/data/directory";
import { getTable } from "$lib/server/data/tables";
import { acceptTransfer, declineTransfer } from "$lib/server/services/studies";
import type { PageServerLoad } from "./$types";

/** STU-02 entry: study list, recruiting first, with the viewer's state. */
export const load: PageServerLoad = async ({ locals }) => {
  const memberId = locals.member!.memberId;
  const [studies, directory, members] = await httpGuard(() =>
    Promise.all([
      getTable("studies"),
      getDirectoryIndex(),
      getTable("members"),
    ]),
  );
  const legacyId = members.find((m) => m.id === memberId)?.legacyMemberId;
  const myIds = new Set([memberId, ...(legacyId ? [legacyId] : [])]);
  const hasMine = (ids: readonly string[]) => ids.some((id) => myIds.has(id));

  const order = {
    recruiting: 0,
    ongoing: 1,
    finished: 2,
    cancelled: 3,
  } as const;
  return {
    studies: [...studies]
      .sort(
        (a, b) =>
          order[a.status] - order[b.status] ||
          compareSemesters(a.semester, b.semester),
      )
      .map((s) => ({
        id: s.id,
        title: s.title,
        semester: s.semester,
        textbook: s.textbook,
        description: s.description,
        status: s.status,
        participantCount: s.participantIds.length,
        organizerNames: s.organizerIds.map(
          (id) => directory.get(id)?.name ?? "Unknown",
        ),
        myState: hasMine(s.organizerIds)
          ? ("organizer" as const)
          : hasMine(s.participantIds)
            ? ("participant" as const)
            : hasMine(s.pendingParticipantIds)
              ? ("pending" as const)
              : ("none" as const),
      })),
    // STU-07: proposals waiting on the viewer's acceptance (§6-5).
    transferOffers: studies
      .filter((s) => s.pendingTransfer?.toMemberId === memberId)
      .map((s) => ({
        studyId: s.id,
        studyTitle: s.title,
        fromName: directory.get(s.organizerIds[0] ?? "")?.name ?? "Unknown",
        requestedAt: s.pendingTransfer!.requestedAt,
      })),
    generatedAt: nowKstIso(),
  };
};

type Ctx = { request: Request; locals: App.Locals };

export const actions = {
  acceptTransfer: async ({ request, locals }: Ctx) => {
    const studyId = formText(await request.formData(), "studyId");
    return handleUserAction(locals, async () => {
      await acceptTransfer(
        studyId,
        locals.member!.memberId,
        await requireActor(locals),
      );
      return {};
    });
  },

  declineTransfer: async ({ request, locals }: Ctx) => {
    const studyId = formText(await request.formData(), "studyId");
    return handleUserAction(locals, async () => {
      await declineTransfer(
        studyId,
        locals.member!.memberId,
        await requireActor(locals),
      );
      return {};
    });
  },
};
