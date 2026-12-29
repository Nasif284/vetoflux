import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface ISyncUpstreamToolsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  upstreamId: string;
}

export interface ISyncUpstreamToolsResult {
  added: number;
  /** Includes tools that returned to their approved definition. */
  changed: number;
  removed: number;
  restored: number;
  unchanged: number;
  /** Every listed tool that waits for a review now, not only those this sync held. */
  held: number;
  toolCount: number;
  durationMs: number;
  syncedAt: Date;
}

export interface ISyncUpstreamTools {
  execute(input: ISyncUpstreamToolsInput): Promise<ISyncUpstreamToolsResult>;
}

export const SYNC_UPSTREAM_TOOLS = Symbol("SyncUpstreamTools");
