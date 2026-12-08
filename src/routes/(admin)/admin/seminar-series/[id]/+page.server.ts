import { error, fail } from "@sveltejs/kit";
import { ensureAdmin, handleAdminAction } from "$lib/server/auth-guards";
import { fieldIssues, formText } from "$lib/domain/form-data";
import { getTable } from "$lib/server/data/tables";
import { directoryPickers } from "$lib/server/data/repos";
import { getDirectoryIndex } from "$lib/server/data/directory";
import { currentTerm } from "$lib/server/core/semester";
import {
  speakerDisplay,
  speakerLine,
  speakerSetFromFormData,
  speakerSetSchema,
} from "$lib/domain/speakers";
import {
  createSeminarSeriesSession,
  getSeminarSeries,
  setSeminarSessionAttendance,
  updateSeminarSeries,
} from "$lib/server/services/seminar-series";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, params }) => {
  await ensureAdmin(locals, { silent: true });
  const [series, pickers, directory, activities, events] = await Promise.all([
    getSeminarSeries(),
    directoryPickers(),
    getDirectoryIndex(),
    getTable("activities"),
    getTable("events"),
  ]);
  const parent = series.find((s) => s.id === params.id);
  if (!parent) throw error(404, "세미나를 찾을 수 없습니다.");
  // 회차마다 표 전체를 훑지 않도록 활동 id로 한 번 색인한다.
  const attendeesOf = new Map(activities.map((a) => [a.id, a.attendeeIds]));
  const eventOf = new Map<string, string>();
  for (const e of events)
    if (!e.studyId && !eventOf.has(e.activityId))
      eventOf.set(e.activityId, e.id);
  return {
    parent: {
      id: parent.id,
      title: parent.title,
      description: parent.description,
    },
    pickers,
    currentTerm: currentTerm(),
    sessions: parent.sessions.map((s) => ({
      ...s,
      attendeeIds: (s.activityId && attendeesOf.get(s.activityId)) || [],
      eventId: (s.activityId && eventOf.get(s.activityId)) || null,
      speakerLine: speakerLine(
        speakerDisplay(s, (id) => directory.get(id)?.name),
      ),
    })),
  };
};

type Ctx = { request: Request; locals: App.Locals; params: { id: string } };
export const actions = {
  update: async ({ request, locals, params }: Ctx) =>
    handleAdminAction(locals, async () => {
      const data = await request.formData();
      await updateSeminarSeries(locals.member!.memberId, params.id, {
        title: formText(data, "title"),
        description: formText(data, "description"),
      });
      return { operation: "updated" };
    }),
  createSession: async ({ request, locals, params }: Ctx) =>
    handleAdminAction(locals, async () => {
      const data = await request.formData();
      const speakers = speakerSetSchema.safeParse(speakerSetFromFormData(data));
      if (!speakers.success)
        return fail(400, {
          error: "VALIDATION_FAILED",
          scope: "session",
          issues: fieldIssues(speakers.error),
        });
      const seminar = await createSeminarSeriesSession(
        locals.member!.memberId,
        params.id,
        {
          title: formText(data, "title"),
          semester: formText(data, "semester"),
          ...speakers.data,
        },
      );
      return { operation: "sessionCreated", seminarId: seminar.id };
    }),
  saveAttendance: async ({ request, locals, params }: Ctx) =>
    handleAdminAction(locals, async () => {
      const data = await request.formData();
      const seminarId = formText(data, "seminarId");
      await setSeminarSessionAttendance(
        locals.member!.memberId,
        params.id,
        seminarId,
        data
          .getAll("attendeeIds")
          .filter((v): v is string => typeof v === "string"),
      );
      return { operation: "attendanceSaved", seminarId };
    }),
};
