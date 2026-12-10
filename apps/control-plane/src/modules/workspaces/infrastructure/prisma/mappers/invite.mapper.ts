import type { Invite as InviteRow } from "../../../../../generated/prisma/client.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export const InviteMapper = {
  toDomain(row: InviteRow): Invite {
    try {
      // created_by is set to NULL only if the inviter's user row is deleted; the entity has no
      // such state, so the row is treated as broken rather than given a made-up inviter.
      if (row.createdBy === null) {
        throw new Error("Invite has no creator.");
      }
      return Invite.restore({
        id: InviteId.create(row.id),
        workspaceId: WorkspaceId.create(row.workspaceId),
        email: EmailAddress.create(row.email),
        role: InviteRole.create(row.role),
        tokenHash: TokenHash.create(new Uint8Array(row.tokenHash)),
        createdBy: UserId.create(row.createdBy),
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
        acceptedAt: row.acceptedAt,
        acceptedBy: row.acceptedBy === null ? null : UserId.create(row.acceptedBy),
      });
    } catch (error) {
      // A stored row that breaks a domain rule is a server fault, not bad client input: a plain
      // Error becomes a generic 500 instead of the value objects' 400 VF_VALIDATION_FAILED.
      throw new Error("A stored invite row is not valid.", { cause: error });
    }
  },
};
