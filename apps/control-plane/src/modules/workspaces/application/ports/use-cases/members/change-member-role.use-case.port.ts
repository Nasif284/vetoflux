import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../domain/value-objects/workspace-id.value-object.ts";

export interface ChangeMemberRoleInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** The target membership's UUID, without `mem_`, as taken from the path. */
  membershipId: string;
  role: string;
  /** The version the caller read. */
  version: number;
  ip: string | null;
}

export interface ChangeMemberRoleResult {
  /** The membership's UUID, without `mem_`. */
  membershipId: string;
  /** The member's user UUID, without `usr_`. */
  userId: string;
  role: string;
  version: number;
  joinedAt: Date;
}

export interface ChangeMemberRole {
  execute(input: ChangeMemberRoleInput): Promise<ChangeMemberRoleResult>;
}

export const CHANGE_MEMBER_ROLE = Symbol("ChangeMemberRole");
