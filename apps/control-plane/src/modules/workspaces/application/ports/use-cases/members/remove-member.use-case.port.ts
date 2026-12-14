import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../domain/value-objects/workspace-id.value-object.ts";

export interface RemoveMemberInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** The target membership's UUID, without `mem_`, as taken from the path. */
  membershipId: string;
  ip: string | null;
}

export interface RemoveMember {
  execute(input: RemoveMemberInput): Promise<void>;
}

export const REMOVE_MEMBER = Symbol("RemoveMember");
