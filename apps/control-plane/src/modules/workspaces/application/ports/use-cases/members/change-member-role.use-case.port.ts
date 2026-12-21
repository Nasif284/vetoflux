import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface ChangeMemberRoleInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  membershipId: string;
  role: string;
  version: number;
  ip: string | null;
}

export interface ChangeMemberRoleResult {
  membershipId: string;
  userId: string;
  role: string;
  version: number;
  joinedAt: Date;
}

export interface ChangeMemberRole {
  execute(input: ChangeMemberRoleInput): Promise<ChangeMemberRoleResult>;
}

export const CHANGE_MEMBER_ROLE = Symbol("ChangeMemberRole");
