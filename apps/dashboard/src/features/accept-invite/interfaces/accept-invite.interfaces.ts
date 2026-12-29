import type { components } from "../../../shared/api-client/schema.gen.ts";

export type InvitePreviewResponse = components["schemas"]["InvitePreviewResponse"];
export type AcceptInviteResponse = components["schemas"]["AcceptInviteResponse"];
export type InviteRole = InvitePreviewResponse["role"];

export interface IInvitePreviewSummary {
  readonly workspaceName: string;
  readonly inviterDisplayName: string | null;
  readonly email: string;
  readonly role: InviteRole;
  readonly expiresAt: string;
  readonly accountExists: boolean;
}
