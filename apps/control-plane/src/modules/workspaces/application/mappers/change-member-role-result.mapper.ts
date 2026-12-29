import type { Membership } from "../../domain/entities/membership.entity.ts";
import type { IChangeMemberRoleResult } from "../ports/use-cases/members/change-member-role.use-case.port.ts";

/** `version` is the one the save returned; the entity still holds the version it was loaded with. */
export function toChangeMemberRoleResult(
  membership: Membership,
  version: number,
): IChangeMemberRoleResult {
  return {
    membershipId: membership.id.value,
    userId: membership.userId.value,
    role: membership.role.value,
    version,
    joinedAt: membership.createdAt,
  };
}
