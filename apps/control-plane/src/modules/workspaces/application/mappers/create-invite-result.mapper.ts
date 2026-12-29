import type { Invite } from "../../domain/entities/invite.entity.ts";
import type { ICreateInviteResult } from "../ports/use-cases/invites/create-invite.use-case.port.ts";

export function toCreateInviteResult(invite: Invite): ICreateInviteResult {
  return {
    id: invite.id.value,
    email: invite.email.value,
    role: invite.role.value,
    expiresAt: invite.expiresAt.toISOString(),
    createdAt: invite.createdAt.toISOString(),
    createdBy: invite.createdBy.value,
  };
}
