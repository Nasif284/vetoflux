import type { MembershipRepository } from "../../application/ports/repositories/membership.repository.port.ts";

/**
 * Stands in until the memberships table exists (spec s4-sign-in Q2): nobody is a member of any
 * workspace yet. Security: null means "not a member", so every workspace route is denied.
 */
export class NoMembershipsRepository implements MembershipRepository {
  // The port's type supplies the (workspaceId, userId) parameters, which this stand-in ignores.
  findRole: MembershipRepository["findRole"] = () => Promise.resolve(null);
}
