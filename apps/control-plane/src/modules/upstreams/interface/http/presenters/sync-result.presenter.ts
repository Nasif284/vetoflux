import type { SyncUpstreamToolsResult } from "../../../application/ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import type { TestUpstreamConnectionResult } from "../../../application/ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import type { ConnectionTestResponse } from "../schemas/connection-test.response.ts";
import type { SyncResultResponse } from "../schemas/sync-result.response.ts";

export function toConnectionTestResponse(
  result: TestUpstreamConnectionResult,
): ConnectionTestResponse {
  return {
    reachable: true,
    toolCount: result.toolCount,
    durationMs: result.durationMs,
    transport: result.transport,
  };
}

export function toSyncResultResponse(result: SyncUpstreamToolsResult): SyncResultResponse {
  return {
    added: result.added,
    changed: result.changed,
    removed: result.removed,
    restored: result.restored,
    unchanged: result.unchanged,
    held: result.held,
    toolCount: result.toolCount,
    durationMs: result.durationMs,
    syncedAt: result.syncedAt.toISOString(),
  };
}
