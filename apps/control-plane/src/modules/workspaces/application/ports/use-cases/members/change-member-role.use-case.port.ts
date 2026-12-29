import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IChangeMemberRoleInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  membershipId: string;
  role: string;
  version: number;
  ip: string | null;
}

export interface IChangeMemberRoleResult {
  membershipId: string;
  userId: string;
  role: string;
  version: number;
  joinedAt: Date;
}

export interface IChangeMemberRole {
  execute(input: IChangeMemberRoleInput): Promise<IChangeMemberRoleResult>;
}

export const CHANGE_MEMBER_ROLE = Symbol("ChangeMemberRole");
