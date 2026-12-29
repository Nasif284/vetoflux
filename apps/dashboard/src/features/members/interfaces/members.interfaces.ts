import type { components } from "../../../shared/api-client/schema.gen.ts";
import type { WorkspaceRole } from "../../workspaces/index.ts";

export type MemberResponse = components["schemas"]["MemberResponse"];
export type MemberResponsePage = components["schemas"]["MemberResponsePage"];
export type MemberRoleResponse = components["schemas"]["MemberRoleResponse"];
export type ChangeMemberRoleRequest = components["schemas"]["ChangeMemberRoleRequest"];
export type InviteResponse = components["schemas"]["InviteResponse"];
export type InviteResponsePage = components["schemas"]["InviteResponsePage"];
export type CreateInviteRequest = components["schemas"]["CreateInviteRequest"];
export type PageMeta = components["schemas"]["PageMeta"];
export type InviteRole = InviteResponse["role"];

export interface IChangeMemberRoleInput {
  readonly memberId: string;
  readonly role: WorkspaceRole;
  readonly version: number;
}

export interface IMemberInviter {
  readonly userId: string;
  readonly displayName: string | null;
}

export interface IMemberSummary {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: WorkspaceRole;
  readonly version: number;
  readonly joinedAt: string;
  readonly invitedBy: IMemberInviter | null;
}

export interface IMembersPageData {
  readonly items: readonly IMemberSummary[];
  readonly meta: PageMeta;
}

export interface IRemoveMemberInput {
  readonly memberId: string;
}

export interface IInviteSummary {
  readonly id: string;
  readonly email: string;
  readonly role: InviteRole;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly expired: boolean;
}

export interface IInvitesPageData {
  readonly items: readonly IInviteSummary[];
  readonly meta: PageMeta;
}

export interface ICreateMemberInviteInput {
  readonly email: string;
  readonly role: InviteRole;
  readonly idempotencyKey?: string;
}
