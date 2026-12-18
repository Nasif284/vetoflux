import type { PreviewInviteResult } from "../../../application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import type { InvitePreviewResponse } from "../schemas/invite-preview.response.ts";

export function toInvitePreviewResponse(result: PreviewInviteResult): InvitePreviewResponse {
  return {
    workspaceName: result.workspaceName,
    inviterDisplayName: result.inviterDisplayName,
    email: result.email,
    role: result.role,
    expiresAt: result.expiresAt.toISOString(),
    accountExists: result.accountExists,
  };
}
