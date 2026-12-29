import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IRemoveMemberInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  membershipId: string;
  ip: string | null;
}

export interface IRemoveMember {
  execute(input: IRemoveMemberInput): Promise<void>;
}

export const REMOVE_MEMBER = Symbol("RemoveMember");
