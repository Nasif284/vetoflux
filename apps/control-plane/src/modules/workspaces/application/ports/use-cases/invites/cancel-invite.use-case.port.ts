import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../domain/value-objects/workspace-id.value-object.ts";

export interface CancelInviteInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** The invite's UUID, without `inv_`, as taken from the path. */
  inviteId: string;
  ip: string | null;
}

export interface CancelInvite {
  execute(input: CancelInviteInput): Promise<void>;
}

export const CANCEL_INVITE = Symbol("CancelInvite");
