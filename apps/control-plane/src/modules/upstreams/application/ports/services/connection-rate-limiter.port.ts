import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface ConnectionRateLimitAnswer {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface ConnectionRateLimiter {
  /** Counts one connection test or sync; both share the workspace's limit. */
  hit(workspaceId: WorkspaceId): Promise<ConnectionRateLimitAnswer>;
}
