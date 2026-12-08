import { error } from "@sveltejs/kit";
import { handleUserAction, requireActor } from "$lib/server/auth-guards";
import { httpGuard } from "$lib/server/core/http";
import { getDirectoryIndex } from "$lib/server/data/directory";
import { getTable } from "$lib/server/data/tables";
import { joinStudy, leaveStudy } from "$lib/server/services/studies";
import { effectiveStatus } from "$lib/server/services/events";
import type { PageServerLoad } from "./$types";

/** STU-02: study detail — join/cancel for members, session list for everyone. */
export const load: PageServerLoad = async ({ locals, params }) => {
  const memberId = locals.member!.memberId;
  const [studies, events, directory, members] = await httpGuard(() =>
    Promise.all([
      getTable("studies"),
      getTable("events"),
      getDirectoryIndex(),
      getTable("members"),
    ]),
  );
  const study = studies.find((s) => s.id === params.id);
  if (!study) throw error(404, "Not Found");

  const legacyId = members.find((m) => m.id === memberId)?.legacyMemberId;
  const myIds = new Set([memberId, ...(legacyId ? [legacyId] : [])]);
  const hasMine = (ids: readonly string[]) => ids.some((id) => myIds.has(id));
  const nameOf = (id: string) => directory.get(id)?.name ?? "Unknown";

  return {
    study: {
      id: study.id,
      title: study.title,
      semester: study.semester,
      textbook: study.textbook,
      description: study.description,
      note: study.note,
      status: study.status,
      organizers: study.organizerIds.map((id) => ({
        id,
        name: nameOf(id),
        department: directory.get(id)?.department ?? "",
      })),
      organizerNames: study.organizerIds.map(nameOf),
      participantNames: study.participantIds.map(nameOf),
      isOrganizer: hasMine(study.organizerIds),
      isParticipant: hasMine(study.participantIds),
      isPending: hasMine(study.pendingParticipantIds),
    },
    sessions: events
      .filter((e) => e.studyId === study.id && e.status !== "cancelled")
      .sort((a, b) => (a.sessionNo ?? 0) - (b.sessionNo ?? 0))
      .map((e) => ({
        sessionNo: e.sessionNo,
        title: e.title,
        date: e.date.start,
        status: effectiveStatus(e),
      })),
  };
};

type Ctx = { locals: App.Locals; params: { id: string } };

export const actions = {
  join: async ({ locals, params }: Ctx) => {
    return handleUserAction(locals, async () => {
      await joinStudy(
        params.id,
        locals.member!.memberId,
        await requireActor(locals),
      );
      return {};
    });
  },

  leave: async ({ locals, params }: Ctx) => {
    return handleUserAction(locals, async () => {
      await leaveStudy(
        params.id,
        locals.member!.memberId,
        await requireActor(locals),
      );
      return {};
    });
  },
};
