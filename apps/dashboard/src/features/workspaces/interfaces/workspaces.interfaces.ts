import type { components } from "../../../shared/api-client/schema.gen.ts";

export type MeResponse = components["schemas"]["MeResponse"];
export type MeWorkspaceResponse = components["schemas"]["MeWorkspace"];
export type WorkspaceResponse = components["schemas"]["WorkspaceResponse"];
export type CreateWorkspaceRequest = components["schemas"]["CreateWorkspaceRequest"];
export type CreateInviteRequest = components["schemas"]["CreateInviteRequest"];
export type InviteResponse = components["schemas"]["InviteResponse"];
export type MyInviteResponse = components["schemas"]["MyInviteResponse"];
export type MyInviteResponsePage = components["schemas"]["MyInviteResponsePage"];
export type AcceptInviteResponse = components["schemas"]["AcceptInviteResponse"];
export type PageMeta = components["schemas"]["PageMeta"];
export type WorkspaceRole = MeWorkspaceResponse["role"];
export type InviteRole = CreateInviteRequest["role"];

export interface CreateWorkspaceInput {
  readonly name: string;
  readonly slug: string;
  readonly timeZone: string;
}

export interface CreateInviteInput {
  readonly email: string;
  readonly role: InviteRole;
}

export interface WorkspaceSummary {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly role: WorkspaceRole;
}

export interface WorkspaceDetail {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: WorkspaceResponse["status"];
  readonly timeZone: string;
  readonly myRole: WorkspaceRole;
}

export interface CurrentWorkspace {
  readonly workspaceId: string;
  readonly slug: string;
  readonly name: string;
  readonly myRole: WorkspaceRole;
}

export interface MeUserSummary {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
}

export interface MeSummary {
  readonly user: MeUserSummary;
  readonly workspaces: readonly WorkspaceSummary[];
}

export interface MyInviteSummary {
  readonly id: string;
  readonly workspaceName: string;
  readonly inviterDisplayName: string | null;
  readonly role: InviteRole;
  readonly expiresAt: string;
}

export interface MyInvitesPageData {
  readonly items: readonly MyInviteSummary[];
  readonly meta: PageMeta;
}
