import { z } from "zod/v4";

/**
 * 세미나 연사 (docs/specs/2026-11-30-external-speakers-design.md).
 *
 * 연사는 두 갈래다: 회원 발표자(`presenterIds`, 회원 DB id)와 외부 연사
 * (`externalSpeakers`, 회원이 아닌 사람). 외부 연사는 승인 때 `speakers`
 * 명단에 오르고, 세미나는 명단 id와 그때의 이름·소속 사본을 함께 가진다 —
 * 명단을 고쳐도 지난 세미나의 표시는 그대로다.
 */

export const SPEAKER_LIMITS = {
  name: 80,
  affiliation: 120,
  bio: 500,
  email: 254,
  members: 20,
  externals: 10,
} as const;

const email = z
  .string()
  .trim()
  .max(SPEAKER_LIMITS.email, "이메일이 너무 깁니다.")
  .refine(
    (v) => v === "" || z.email().safeParse(v).success,
    "올바른 이메일 주소를 입력해 주세요.",
  );

export const externalSpeakerSchema = z.object({
  speakerId: z.string().trim().min(1).max(64).nullable(),
  name: z
    .string()
    .trim()
    .min(1, "외부 연사의 이름을 입력해 주세요.")
    .max(SPEAKER_LIMITS.name, `이름은 ${SPEAKER_LIMITS.name}자 이하입니다.`),
  affiliation: z
    .string()
    .trim()
    .max(
      SPEAKER_LIMITS.affiliation,
      `소속은 ${SPEAKER_LIMITS.affiliation}자 이하입니다.`,
    ),
  bio: z
    .string()
    .trim()
    .max(SPEAKER_LIMITS.bio, `약력은 ${SPEAKER_LIMITS.bio}자 이하입니다.`),
  email,
});
export type ExternalSpeaker = z.infer<typeof externalSpeakerSchema>;

/** 회원 발표자 id → 이 세미나의 연락 이메일. 비어 있으면 키가 없다. */
export const presenterEmailsSchema = z.record(z.string(), email);
export type PresenterEmails = z.infer<typeof presenterEmailsSchema>;

/**
 * 연사 묶음 규칙: 회원 0~20명, 외부 0~10명, 합계 1명 이상(D-000278).
 * 신청 폼과 관리자 기록 편집기가 같은 규칙을 쓴다.
 */
export const speakerFields = {
  presenterIds: z
    .array(z.string().trim().min(1).max(64))
    .max(
      SPEAKER_LIMITS.members,
      `회원 발표자는 ${SPEAKER_LIMITS.members}명까지 지정할 수 있습니다.`,
    ),
  externalSpeakers: z
    .array(externalSpeakerSchema)
    .max(
      SPEAKER_LIMITS.externals,
      `외부 연사는 ${SPEAKER_LIMITS.externals}명까지 지정할 수 있습니다.`,
    ),
  presenterEmails: presenterEmailsSchema,
};

type SpeakerFieldsOut = {
  presenterIds: string[];
  externalSpeakers: ExternalSpeaker[];
  presenterEmails: PresenterEmails;
};

/**
 * speakerFields를 가진 object schema에 합계 규칙과 이메일 정리를 붙인다.
 * 고른 회원의 이메일만 남긴다 — 지운 발표자의 연락처가 남지 않게.
 */
export function withSpeakerRules<T extends SpeakerFieldsOut>(
  schema: z.ZodType<T>,
) {
  return schema
    .refine((s) => s.presenterIds.length + s.externalSpeakers.length > 0, {
      path: ["presenterIds"],
      message: "발표자를 한 명 이상 지정해 주세요.",
      // 다른 칸에 오류가 있어도 함께 알린다 — 연사 칸의 형태만 맞으면 된다.
      when: ({ value }) => {
        const v = value as Partial<SpeakerFieldsOut> | undefined;
        return (
          Array.isArray(v?.presenterIds) && Array.isArray(v?.externalSpeakers)
        );
      },
    })
    .transform((s) => ({
      ...s,
      presenterEmails: Object.fromEntries(
        Object.entries(s.presenterEmails).filter(
          ([id, value]) => value !== "" && s.presenterIds.includes(id),
        ),
      ),
    }));
}

export const speakerSetSchema = withSpeakerRules(z.object(speakerFields));
export type SpeakerSet = z.output<typeof speakerSetSchema>;

/**
 * 폼 전송 형식. 회원 발표자는 `presenterIds`(쉼표 구분)와 `presenterEmail:<id>`,
 * 외부 연사는 같은 순번의 `externalSpeaker{Id,Name,Affiliation,Bio,Email}` 묶음.
 * 행 순서는 화면 순서이며, 이름이 빈 행은 화면의 빈 입력 줄이라 버린다.
 */
export function speakerSetFromFormData(data: FormData) {
  const presenterIds = [
    ...new Set(
      String(data.get("presenterIds") ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  const presenterEmails: Record<string, string> = {};
  for (const id of presenterIds) {
    const value = data.get(`presenterEmail:${id}`);
    if (typeof value === "string") presenterEmails[id] = value;
  }
  const column = (key: string) => data.getAll(key).map((v) => String(v));
  const names = column("externalSpeakerName");
  const ids = column("externalSpeakerId");
  const affiliations = column("externalSpeakerAffiliation");
  const bios = column("externalSpeakerBio");
  const emails = column("externalSpeakerEmail");
  const externalSpeakers = names
    .map((name, i) => ({
      speakerId: ids[i]?.trim() || null,
      name,
      affiliation: affiliations[i] ?? "",
      bio: bios[i] ?? "",
      email: emails[i] ?? "",
    }))
    .filter((s) => s.name.trim() !== "" || s.speakerId !== null);
  return { presenterIds, presenterEmails, externalSpeakers };
}

// ---- 표시 -------------------------------------------------------------------

export interface SpeakerSource {
  presenterIds: readonly string[];
  externalSpeakers: readonly Pick<
    ExternalSpeaker,
    "name" | "affiliation" | "bio"
  >[];
}

export interface SpeakerDisplay {
  members: string[];
  externals: { name: string; affiliation: string; bio: string }[];
}

/** 회원 이름은 `nameOf`로 푼다. 풀리지 않는 id는 "알 수 없음". */
export function speakerDisplay(
  source: SpeakerSource,
  nameOf: (id: string) => string | undefined,
): SpeakerDisplay {
  return {
    members: source.presenterIds.map((id) => nameOf(id) ?? "알 수 없음"),
    externals: source.externalSpeakers.map(({ name, affiliation, bio }) => ({
      name,
      affiliation,
      bio,
    })),
  };
}

/** "홍길동 (KAIST 수리과학과 교수, 초청)" */
export function externalLabel(s: { name: string; affiliation: string }) {
  return `${s.name} (${s.affiliation ? `${s.affiliation}, ` : ""}초청)`;
}

/** "김회원, 홍길동 (KAIST 수리과학과 교수, 초청)" — 연사가 없으면 "". */
export function speakerLine(display: SpeakerDisplay): string {
  return [...display.members, ...display.externals.map(externalLabel)].join(
    ", ",
  );
}

/** 포스터용: 첫 연사 + "외 N명" (회원·외부 합산). */
export function speakerShortLine(display: SpeakerDisplay): string {
  const all = [...display.members, ...display.externals.map((s) => s.name)];
  if (all.length === 0) return "";
  return all.length === 1 ? all[0] : `${all[0]} 외 ${all.length - 1}명`;
}

/**
 * 연락 이메일이 있는 연사 — 관리자 화면과 공지 메일에만 쓴다(D-000283).
 * 회원 → 외부 순서, 이메일이 빈 연사는 뺀다.
 */
export function speakerContacts(
  source: {
    presenterIds: readonly string[];
    externalSpeakers: readonly Pick<ExternalSpeaker, "name" | "email">[];
    presenterEmails: Readonly<Record<string, string>>;
  },
  nameOf: (id: string) => string | undefined,
): { name: string; email: string }[] {
  return [
    ...source.presenterIds.map((id) => ({
      name: nameOf(id) ?? "알 수 없음",
      email: source.presenterEmails[id] ?? "",
    })),
    ...source.externalSpeakers.map(({ name, email }) => ({ name, email })),
  ].filter((c) => c.email !== "");
}

// ---- 담당 ------------------------------------------------------------------

/**
 * 세미나를 관리(출석 저장·개설자 취소)하는 회원 (D-000278).
 * 회원 발표자가 있으면 그들, 없으면 신청자. 관리자 직접 기록(신청 없음)은
 * 관리자만 관리하므로 빈 목록이다. SQL의 app_seminar_managed_by가 같은 규칙이다.
 */
export function seminarManagerIds(
  seminar: { presenterIds: readonly string[] },
  requesterId: string | null,
): string[] {
  if (seminar.presenterIds.length > 0) return [...seminar.presenterIds];
  return requesterId ? [requesterId] : [];
}
