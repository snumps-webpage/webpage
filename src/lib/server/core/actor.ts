import { createHash } from "node:crypto";
import {
  bootstrapAdminActorId,
  bootstrapAdminEmailHashes,
  isBootstrapAdminEmail,
} from "./admin-bootstrap";
import { AppError } from "./errors";

/** Minimal member shape required to build an authenticated actor (avoids guards cycle). */
export interface ActorMemberInput {
  memberId: string;
  privateInfoId: string | null;
}

/** Authenticated identity only; grants are re-evaluated on the locked DB rows. */
export interface AuthenticatedActor {
  kind: "member" | "bootstrap";
  memberId: string;
  emailHash: string;
  bootstrapEmailHashes?: string[];
}

export function buildActor(
  member: ActorMemberInput,
  email: string,
): AuthenticatedActor {
  const normalized = email.trim().toLowerCase();
  const emailHash = createHash("sha256").update(normalized).digest("hex");
  if (member.privateInfoId === null) {
    if (
      !isBootstrapAdminEmail(normalized) ||
      member.memberId !== bootstrapAdminActorId(normalized)
    )
      throw new AppError("FORBIDDEN");
    return {
      kind: "bootstrap",
      memberId: member.memberId,
      emailHash,
      bootstrapEmailHashes: bootstrapAdminEmailHashes(),
    };
  }
  return { kind: "member", memberId: member.memberId, emailHash };
}
