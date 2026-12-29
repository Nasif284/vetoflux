import type { Invite } from "../../domain/entities/invite.entity.ts";
import type { ListedInvite } from "../ports/use-cases/invites/list-invites.use-case.port.ts";

export function toListedInvite(invite: Invite, now: Date): ListedInvite {
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    expiresAt: invite.expiresAt,
    expired: invite.isExpiredAt(now),
    createdAt: invite.createdAt,
    createdBy: invite.createdBy,
  };
}
