import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface ICancelInviteInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  inviteId: string;
  ip: string | null;
}

export interface ICancelInvite {
  execute(input: ICancelInviteInput): Promise<void>;
}

export const CANCEL_INVITE = Symbol("CancelInvite");
