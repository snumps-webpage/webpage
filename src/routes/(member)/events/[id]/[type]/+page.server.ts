import { error } from "@sveltejs/kit";
import { ensureSession, handleUserAction } from "$lib/server/auth-guards";
import { AppError } from "$lib/server/core/errors";
import { getDirectoryIndex } from "$lib/server/data/directory";
import {
  checkIn,
  effectiveStatus,
  isSeminarType,
} from "$lib/server/services/events";
import { getTable } from "$lib/server/data/tables";
import { speakerDisplay, speakerLine } from "$lib/domain/speakers";
import { getMemberVisibleEvents } from "$lib/server/services/visibility";
import { parseGoogleName } from "$lib/utils";
import type { PageServerLoad } from "./$types";
import { sendAttendanceNotification } from "$lib/server/mail";

/** EVT-01 / SEM-05: the shared check-in page behind the obfuscated link. */

async function findByPathId(pathId: string) {
  // 취소된 세미나의 출석 링크는 주소를 아는 사람에게도 열리지 않는다 —
  // 회원 면의 단일 통로를 쓴다 (services/visibility.ts).
  return (
    (await getMemberVisibleEvents()).find((e) => e.pathId === pathId) ?? null
  );
}

export const load: PageServerLoad = async ({ params, locals, url }) => {
  const session = await ensureSession(locals, url);

  const event = await findByPathId(params.id);
  if (!event) throw error(404, "Event not found");
  // Code mismatch 404s BEFORE any state is revealed (§5-4, review low-10).
  if (params.type !== event.attendCode) throw error(404, "Event not found");
  if (effectiveStatus(event) !== "active")
    throw error(403, "Event is not active");

  // 메타 정보: 세미나의 발표자(회원·초청 연사)와 스터디 회차 번호.
  // 초청 연사는 세미나 행에만 있으므로 이벤트의 활동으로 세미나를 찾는다.
  // 회원 이름은 legacy id도 풀리도록 통합 디렉터리로 해석한다.
  const [memberById, seminars] = await Promise.all([
    getDirectoryIndex(),
    isSeminarType(event.type) ? getTable("seminars") : [],
  ]);
  const seminar = seminars.find((s) => s.activityId === event.activityId);
  const entries: { label: string; value: string }[] = [];
  const speakers = speakerLine(
    speakerDisplay(
      seminar ?? { presenterIds: event.presenterIds, externalSpeakers: [] },
      (id) => memberById.get(id)?.name,
    ),
  );
  if (speakers) entries.push({ label: "발표자", value: speakers });
  if (event.sessionNo !== null) {
    entries.push({ label: "회차", value: `${event.sessionNo}회차` });
  }
  const context =
    entries.length > 0
      ? {
          primaryLabel: entries[0].label,
          primaryValue: entries[0].value,
          secondaryLabel: entries[1]?.label ?? "종류",
          secondaryValue: entries[1]?.value ?? event.type,
        }
      : null;

  return {
    event: { title: event.title, type: event.type, date: event.date.start },
    context,
    user: session.user,
    actionType: "attend",
  };
};

export const actions = {
  attend: async ({
    params,
    locals,
  }: {
    params: { id: string; type: string };
    locals: App.Locals;
  }) => {
    return handleUserAction(locals, async (session) => {
      const event = await findByPathId(params.id);
      if (!event || params.type !== event.attendCode)
        throw new AppError("NOT_FOUND");

      const member = locals.member;
      if (!member) throw new AppError("FORBIDDEN");

      try {
        await checkIn(event, member.memberId);
      } catch (e) {
        if (e instanceof AppError && e.code === "CONFLICT") {
          throw new AppError("CONFLICT", {
            userMessage: "이미 출석하셨습니다.",
          });
        }
        throw e;
      }

      const { name } = parseGoogleName(session.user.name);
      await sendAttendanceNotification(name || member.name, event.title);
      return {};
    });
  },
};
