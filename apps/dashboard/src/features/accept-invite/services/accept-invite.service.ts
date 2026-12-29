import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  AcceptInviteResponse,
  InvitePreviewResponse,
  IInvitePreviewSummary,
} from "../interfaces/accept-invite.interfaces.ts";

export function toInvitePreviewSummary(response: InvitePreviewResponse): IInvitePreviewSummary {
  return {
    workspaceName: response.workspaceName,
    inviterDisplayName: response.inviterDisplayName,
    email: response.email,
    role: response.role,
    expiresAt: response.expiresAt,
    accountExists: response.accountExists,
  };
}

export function createAcceptInviteService(http: IHttpClient) {
  return {
    async previewInvite(token: string): Promise<IInvitePreviewSummary> {
      const response = await http.request<InvitePreviewResponse>("/api/v1/invites/preview", {
        method: "POST",
        body: { token },
      });
      return toInvitePreviewSummary(response);
    },

    async acceptInvite(token: string): Promise<AcceptInviteResponse> {
      return http.request<AcceptInviteResponse>("/api/v1/invites/accept", {
        method: "POST",
        body: { token },
      });
    },
  };
}

export type AcceptInviteService = ReturnType<typeof createAcceptInviteService>;
