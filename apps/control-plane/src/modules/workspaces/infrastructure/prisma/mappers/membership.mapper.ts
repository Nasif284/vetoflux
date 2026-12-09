import type { Membership as MembershipRow } from "../../../../../generated/prisma/client.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export const MembershipMapper = {
  toDomain(row: MembershipRow): Membership {
    try {
      return Membership.restore({
        id: MembershipId.create(row.id),
        workspaceId: WorkspaceId.create(row.workspaceId),
        userId: UserId.create(row.userId),
        role: Role.create(row.role),
        invitedBy: row.invitedBy === null ? null : UserId.create(row.invitedBy),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        version: row.version,
      });
    } catch (error) {
      // Same reason as the workspace mapper: a broken stored row is a 500, not a 400.
      throw new Error("A stored membership row is not valid.", { cause: error });
    }
  },
};
