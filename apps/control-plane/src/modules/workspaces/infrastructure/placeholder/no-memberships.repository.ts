import { DomainError } from "@vetoflux/errors";
import type { MembershipRepository } from "../../application/ports/repositories/membership.repository.port.ts";

/**
 * Stands in until the memberships table exists (spec s4-sign-in Q2): nobody is a member of any
 * workspace yet. Security: null means "not a member", so every workspace route is denied.
 */
export class NoMembershipsRepository implements MembershipRepository {
  // The port's type supplies the (workspaceId, userId) parameters, which this stand-in ignores.
  findRole: MembershipRepository["findRole"] = () => Promise.resolve(null);

  listForUser: MembershipRepository["listForUser"] = () => Promise.resolve([]);

  findById: MembershipRepository["findById"] = () => Promise.resolve(null);

  findByUser: MembershipRepository["findByUser"] = () => Promise.resolve(null);

  // Security: 0, not 1 or more, so the last-owner rule refuses any demotion or removal.
  countOwners: MembershipRepository["countOwners"] = () => Promise.resolve(0);

  // Security: a stand-in has nowhere to save, so it refuses rather than pretend a write happened.
  add: MembershipRepository["add"] = () =>
    Promise.reject(new DomainError("VF_INTERNAL", "Memberships cannot be saved yet."));

  save: MembershipRepository["save"] = () =>
    Promise.reject(new DomainError("VF_INTERNAL", "Memberships cannot be saved yet."));

  remove: MembershipRepository["remove"] = () =>
    Promise.reject(new DomainError("VF_INTERNAL", "Memberships cannot be removed yet."));
}
