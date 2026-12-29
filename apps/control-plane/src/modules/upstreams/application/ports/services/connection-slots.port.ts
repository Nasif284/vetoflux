import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IConnectionCaller {
  workspaceId: WorkspaceId;
  userId: UserId;
}

/** Limits how many connection tests and syncs run at the same moment. */
export interface IConnectionSlots {
  /** Takes a slot and returns the function that frees it, or null when none is free. */
  acquire(caller: IConnectionCaller): (() => void) | null;
}
