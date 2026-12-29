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

export interface ICreateWorkspaceInput {
  readonly name: string;
  readonly slug: string;
  readonly timeZone: string;
}

export interface ICreateInviteInput {
  readonly email: string;
  readonly role: InviteRole;
}

export interface IWorkspaceSummary {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly role: WorkspaceRole;
}

export interface IWorkspaceDetail {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: WorkspaceResponse["status"];
  readonly timeZone: string;
  readonly myRole: WorkspaceRole;
}

export interface ICurrentWorkspace {
  readonly workspaceId: string;
  readonly slug: string;
  readonly name: string;
  readonly myRole: WorkspaceRole;
}

export interface IMeUserSummary {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
}

export interface IMeSummary {
  readonly user: IMeUserSummary;
  readonly workspaces: readonly IWorkspaceSummary[];
}

export interface IMyInviteSummary {
  readonly id: string;
  readonly workspaceName: string;
  readonly inviterDisplayName: string | null;
  readonly role: InviteRole;
  readonly expiresAt: string;
}

export interface IMyInvitesPageData {
  readonly items: readonly IMyInviteSummary[];
  readonly meta: PageMeta;
}
