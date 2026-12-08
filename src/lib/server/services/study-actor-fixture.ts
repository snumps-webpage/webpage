/** Test fixture only: bind a named actor without changing an existing member's state. */
import { createHash } from "node:crypto";
import { MAIL_PREFERENCE_TYPES } from "$lib/domain/account";
import { currentTerm } from "$lib/server/core/semester";
import { nowKstIso } from "$lib/server/core/time";
import type { AuthenticatedActor } from "$lib/server/core/actor";
import { mutate } from "$lib/server/data/tables";

export async function seedStudyActor(
  memberId: string,
  {
    admin = false,
    email: suppliedEmail,
  }: { admin?: boolean; email?: string } = {},
): Promise<AuthenticatedActor> {
  const email = suppliedEmail ?? `actor-${memberId}@example.test`;
  await mutate("members", (rows) => {
    if (rows.some((row) => row.id === memberId)) return rows;
    return [
      ...rows,
      {
        id: memberId,
        name: memberId,
        department: "",
        joinedAt: "2024-03-01",
        status: "regular",
        statusChangedAt: nowKstIso(),
        withdrawal: null,
        isAlumni: true,
        alumniRevoked: false,
        alumniRevocationReason: null,
        roles: [],
        isAdmin: admin,
        publicContact: null,
        project: null,
        legacyMemberId: null,
        sourceRequestId: null,
      },
    ];
  });
  await mutate("private-info", (rows) => {
    const own = rows.find((row) => row.memberId === memberId);
    if (own)
      return rows.map((row) => (row.id === own.id ? { ...row, email } : row));
    return [
      ...rows,
      {
        id: `actor-pi-${memberId}`,
        memberId,
        email,
        phone: "",
        background: "",
        studentId: "",
        mailPrefs: Object.fromEntries(
          MAIL_PREFERENCE_TYPES.map((type) => [type, true]),
        ) as Record<(typeof MAIL_PREFERENCE_TYPES)[number], boolean>,
        hidePublicPhone: false,
        sourceRequestId: null,
      },
    ];
  });
  await mutate("registrations", (rows) =>
    rows.some((row) => row.memberId === memberId && row.term === currentTerm())
      ? rows
      : [
          ...rows,
          {
            id: `actor-reg-${memberId}`,
            memberId,
            term: currentTerm(),
            registeredAt: nowKstIso(),
            sourceRequestId: null,
          },
        ],
  );
  return {
    kind: "member",
    memberId,
    emailHash: createHash("sha256").update(email).digest("hex"),
  };
}
