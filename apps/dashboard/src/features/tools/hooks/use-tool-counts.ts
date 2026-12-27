import { ALL_STATUSES, type StatusFilter, ToolStatuses } from "../constants/tool-statuses.ts";
import type { ToolStatus } from "../interfaces/tools.interfaces.ts";
import { useToolCount } from "./use-tool-count.ts";

/** `undefined` while a number is unknown: it loads, or it failed. */
export type ToolCounts = Readonly<Record<StatusFilter, number | undefined>>;

export function useToolCounts(workspaceId: string, upstreamId: string | null): ToolCounts {
  function useKnownCount(status: ToolStatus | null): number | undefined {
    const query = useToolCount(workspaceId, { status, upstreamId });
    return query.isError ? undefined : query.data;
  }

  return {
    [ToolStatuses.HELD]: useKnownCount(ToolStatuses.HELD),
    [ToolStatuses.ACTIVE]: useKnownCount(ToolStatuses.ACTIVE),
    [ToolStatuses.DISABLED]: useKnownCount(ToolStatuses.DISABLED),
    [ALL_STATUSES]: useKnownCount(null),
  };
}
