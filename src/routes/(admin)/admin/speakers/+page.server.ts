import { fail } from "@sveltejs/kit";
import { z } from "zod/v4";
import { ensureAdmin, handleAdminAction } from "$lib/server/auth-guards";
import { getTable } from "$lib/server/data/tables";
import { fieldIssues, formText } from "$lib/domain/form-data";
import { externalSpeakerSchema } from "$lib/domain/speakers";
import { deleteSpeaker, updateSpeaker } from "$lib/server/services/speakers";
import type { PageServerLoad } from "./$types";

/** 외부 연사 명단 (D-000285): 승인이 등록하고, 여기서 고치거나 지운다. */
export const load: PageServerLoad = async ({ locals }) => {
  await ensureAdmin(locals, { silent: true });
  const [speakers, seminars] = await Promise.all([
    getTable("speakers"),
    getTable("seminars"),
  ]);
  // 연사별로 세미나 표를 다시 훑지 않도록 한 번 센다.
  const used = new Map<string, number>();
  for (const s of seminars)
    for (const e of s.externalSpeakers)
      if (e.speakerId) used.set(e.speakerId, (used.get(e.speakerId) ?? 0) + 1);
  return {
    speakers: [...speakers]
      .sort((a, b) => a.name.localeCompare(b.name, "ko-KR"))
      .map((s) => ({ ...s, seminarCount: used.get(s.id) ?? 0 })),
  };
};

const patchSchema = externalSpeakerSchema.omit({ speakerId: true });

type Ctx = { request: Request; locals: App.Locals };
export const actions = {
  update: async ({ request, locals }: Ctx) => {
    const data = await request.formData();
    return handleAdminAction(locals, async () => {
      const id = formText(data, "id");
      const parsed = patchSchema.safeParse({
        name: formText(data, "name"),
        affiliation: formText(data, "affiliation"),
        bio: formText(data, "bio"),
        email: formText(data, "email"),
      });
      if (!id || !parsed.success)
        return fail(400, {
          error: "VALIDATION_FAILED",
          id,
          issues: parsed.success ? {} : fieldIssues(parsed.error as z.ZodError),
        });
      await updateSpeaker(id, parsed.data);
      return { operation: "updated", id };
    });
  },
  delete: async ({ request, locals }: Ctx) => {
    const data = await request.formData();
    return handleAdminAction(locals, async () => {
      await deleteSpeaker(formText(data, "id"));
      return { operation: "deleted" };
    });
  },
};
