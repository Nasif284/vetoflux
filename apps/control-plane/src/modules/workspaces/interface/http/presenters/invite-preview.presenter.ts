import type { IPreviewInviteResult } from "../../../application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import type { IInvitePreviewResponse } from "../schemas/invite-preview.response.ts";

export function toInvitePreviewResponse(result: IPreviewInviteResult): IInvitePreviewResponse {
  return {
    workspaceName: result.workspaceName,
    inviterDisplayName: result.inviterDisplayName,
    email: result.email,
    role: result.role,
    expiresAt: result.expiresAt.toISOString(),
    accountExists: result.accountExists,
  };
}
