import { AppError } from "$lib/server/core/errors";
import type { PrivateInfo } from "$lib/server/data/schemas";
import { mutate } from "$lib/server/data/tables";

/**
 * 회원 본인 정보(연락처·배경·메일 수신·공개 전화번호 숨김) 변경 서비스.
 * 호출부(라우트 액션)는 세션에서 해석한 memberId만 넘기며, 표 직접 쓰기를 하지 않는다.
 */

export async function updateOwnProfile(
  memberId: string,
  profile: { phone: string; background: string },
): Promise<void> {
  await mutate("private-info", (rows) => {
    const idx = rows.findIndex((p) => p.memberId === memberId);
    if (idx === -1) throw new AppError("NOT_FOUND");
    rows[idx] = { ...rows[idx], ...profile };
    return rows;
  });
}

export async function updateOwnMailPref(
  memberId: string,
  type: keyof PrivateInfo["mailPrefs"],
  enabled: boolean,
): Promise<void> {
  await mutate("private-info", (rows) => {
    const idx = rows.findIndex((p) => p.memberId === memberId);
    if (idx === -1) throw new AppError("NOT_FOUND");
    rows[idx] = {
      ...rows[idx],
      mailPrefs: { ...rows[idx].mailPrefs, [type]: enabled },
    };
    return rows;
  });
}

export async function updateOwnHidePublicPhone(
  memberId: string,
  hide: boolean,
): Promise<void> {
  await mutate("private-info", (rows) => {
    const idx = rows.findIndex((p) => p.memberId === memberId);
    if (idx === -1) throw new AppError("NOT_FOUND");
    rows[idx] = { ...rows[idx], hidePublicPhone: hide };
    return rows;
  });
}
