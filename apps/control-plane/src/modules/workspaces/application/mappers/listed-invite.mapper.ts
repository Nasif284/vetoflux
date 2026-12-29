import type { Invite } from "../../domain/entities/invite.entity.ts";
import type { IListedInvite } from "../ports/use-cases/invites/list-invites.use-case.port.ts";

export function toListedInvite(invite: Invite, now: Date): IListedInvite {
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
