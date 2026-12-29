import { PlainTextName } from "../../../../shared/domain/value-objects/plain-text-name.value-object.ts";
import type { Invite } from "../../domain/entities/invite.entity.ts";
import type { IPreviewInviteResult } from "../ports/use-cases/invites/preview-invite.use-case.port.ts";

// Security: these names were chosen by other people and are shown outside their workspace.
export function toInvitePreview(source: {
  invite: Invite;
  workspaceName: string;
  inviterName: string | null;
  accountExists: boolean;
}): IPreviewInviteResult {
  const { invite, workspaceName, inviterName, accountExists } = source;
  return {
    workspaceName: PlainTextName.clean(workspaceName),
    inviterDisplayName: PlainTextName.cleanOrNull(inviterName),
    email: invite.email.value,
    role: invite.role.value,
    expiresAt: invite.expiresAt,
    accountExists,
  };
}
