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

export interface ChangeMemberRoleInput {
  readonly memberId: string;
  readonly role: WorkspaceRole;
  readonly version: number;
}

export interface MemberInviter {
  readonly userId: string;
  readonly displayName: string | null;
}

export interface MemberSummary {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: WorkspaceRole;
  readonly version: number;
  readonly joinedAt: string;
  readonly invitedBy: MemberInviter | null;
}

export interface MembersPageData {
  readonly items: readonly MemberSummary[];
  readonly meta: PageMeta;
}

export interface RemoveMemberInput {
  readonly memberId: string;
}

export interface InviteSummary {
  readonly id: string;
  readonly email: string;
  readonly role: InviteRole;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly expired: boolean;
}

export interface InvitesPageData {
  readonly items: readonly InviteSummary[];
  readonly meta: PageMeta;
}

export interface CreateMemberInviteInput {
  readonly email: string;
  readonly role: InviteRole;
  readonly idempotencyKey?: string;
}
