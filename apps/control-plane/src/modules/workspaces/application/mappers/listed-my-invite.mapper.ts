import { PlainTextName } from "../../../../shared/domain/value-objects/plain-text-name.value-object.ts";
import type { MyInvite } from "../ports/repositories/my-invite.repository.port.ts";

// Security: these names were chosen by other people and are shown outside their workspace.
export function toListedMyInvite(invite: MyInvite): MyInvite {
  return {
    inviteId: invite.inviteId,
    workspaceName: PlainTextName.clean(invite.workspaceName),
    inviterDisplayName: PlainTextName.cleanOrNull(invite.inviterDisplayName),
    role: invite.role,
    expiresAt: invite.expiresAt,
  };
}
