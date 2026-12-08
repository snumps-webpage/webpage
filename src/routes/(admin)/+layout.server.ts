import type { LayoutServerLoad } from "./$types";

/**
 * Admin zone: the guard already 404s everyone below admin, so `isAdmin: true`
 * is a fact here rather than an assumption.
 *
 * `isMember` is deliberately NOT set. The root layout computes it as
 * `!!member && member.status !== "withdrawn"`. Withdrawal also revokes admin
 * authority (D-000267); the zone guard rejects legacy withdrawn admin records.
 * Restating isMember here would shadow the root layout's value.
 */
export const load: LayoutServerLoad = async (event) => {
  return {
    session: await event.locals.auth(),
    isAdmin: true,
  };
};
