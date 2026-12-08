import { fail } from "@sveltejs/kit";
import {
  DEFAULT_MAIL_PREFS,
  validateMailPreferenceForm,
} from "$lib/domain/account";
import { PUBLIC_EXECUTIVE_TITLES } from "$lib/domain/executive-profile";
import { formText } from "$lib/domain/form-data";
import { handleUserAction } from "$lib/server/auth-guards";
import { AppError } from "$lib/server/core/errors";
import { currentTerm } from "$lib/server/core/semester";
import { getTable, mutate } from "$lib/server/data/tables";
import { formatPhoneForDisplay } from "$lib/utils";
import type { PageServerLoad } from "./$types";

/** MEM-06: mail preference toggle — also the landing page of the opt-out link. */
export const load: PageServerLoad = async ({ locals }) => {
  const memberId = locals.member!.memberId;
  const [infos, members] = await Promise.all([
    getTable("private-info"),
    getTable("members"),
  ]);
  const info = infos.find((p) => p.memberId === memberId);
  const me = members.find((m) => m.id === memberId);
  // 전화 공개 토글은 현 학기 회장/부회장에게만 의미가 있다 — 그때만 노출.
  const isCurrentExecutive = !!me?.roles.some(
    (r) =>
      r.term === currentTerm() &&
      (PUBLIC_EXECUTIVE_TITLES as readonly string[]).includes(r.title),
  );
  return {
    mailPrefs: info?.mailPrefs ?? { ...DEFAULT_MAIL_PREFS },
    email: info?.email ?? "",
    isCurrentExecutive,
    hidePublicPhone: info?.hidePublicPhone ?? false,
    phone: formatPhoneForDisplay(info?.phone ?? ""),
  };
};

export const actions = {
  setMailPref: async ({
    request,
    locals,
  }: {
    request: Request;
    locals: App.Locals;
  }) => {
    const data = await request.formData();
    return handleUserAction(locals, async () => {
      // A malformed `enabled` used to read as false and unsubscribe silently.
      const parsed = validateMailPreferenceForm(data);
      if (!parsed.success) return fail(400, parsed.failure);
      const { type, enabled } = parsed.data;

      const memberId = locals.member!.memberId;
      await mutate("private-info", (rows) => {
        const idx = rows.findIndex((p) => p.memberId === memberId);
        if (idx === -1) throw new AppError("NOT_FOUND");
        rows[idx] = {
          ...rows[idx],
          mailPrefs: { ...rows[idx].mailPrefs, [type]: enabled },
        };
        return rows;
      });
      return {};
    });
  },

  setPhonePublic: async ({
    request,
    locals,
  }: {
    request: Request;
    locals: App.Locals;
  }) => {
    const data = await request.formData();
    return handleUserAction(locals, async () => {
      const rawHide = formText(data, "hide");
      if (rawHide !== "true" && rawHide !== "false") {
        return fail(400, {
          error: "VALIDATION_FAILED" as const,
          issues: { hide: "공개 설정 값이 올바르지 않습니다." },
          values: { hide: rawHide },
        });
      }
      const hide = rawHide === "true";
      const memberId = locals.member!.memberId;
      await mutate("private-info", (rows) => {
        const idx = rows.findIndex((p) => p.memberId === memberId);
        if (idx === -1) throw new AppError("NOT_FOUND");
        rows[idx] = { ...rows[idx], hidePublicPhone: hide };
        return rows;
      });
      return {};
    });
  },
};
