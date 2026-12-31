import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IDiscardDraftInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
}

export interface IDiscardDraft {
  execute(input: IDiscardDraftInput): Promise<void>;
}

export const DISCARD_DRAFT = Symbol("DiscardDraft");
