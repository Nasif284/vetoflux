import type { ISyncUpstreamToolsResult } from "../../../application/ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import type { ITestUpstreamConnectionResult } from "../../../application/ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import type { IConnectionTestResponse } from "../schemas/connection-test.response.ts";
import type { ISyncResultResponse } from "../schemas/sync-result.response.ts";

export function toConnectionTestResponse(
  result: ITestUpstreamConnectionResult,
): IConnectionTestResponse {
  return {
    reachable: true,
    toolCount: result.toolCount,
    durationMs: result.durationMs,
    transport: result.transport,
  };
}

export function toSyncResultResponse(result: ISyncUpstreamToolsResult): ISyncResultResponse {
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
