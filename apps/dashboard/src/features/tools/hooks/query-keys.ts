import { upstreamsQueryKeys } from "../../upstreams/index.ts";
import type { IToolsFilter } from "../interfaces/tools.interfaces.ts";

/** `upstreams` owns the two roots, because a change to an upstream reloads its tools. */
export const toolsQueryKeys = {
  toolsAll: upstreamsQueryKeys.toolsAll,
  tools: (workspaceId: string, filter: IToolsFilter, page: number) =>
    [...upstreamsQueryKeys.toolsAll(workspaceId), { ...filter, page }] as const,
  ofUpstream: (workspaceId: string, upstreamId: string | null) =>
    [...upstreamsQueryKeys.toolsAll(workspaceId), "of-upstream", upstreamId] as const,
  count: (workspaceId: string, filter: IToolsFilter) =>
    [...upstreamsQueryKeys.toolsAll(workspaceId), "count", filter] as const,
  tool: (workspaceId: string, toolId: string | null) =>
    [...upstreamsQueryKeys.toolAll(workspaceId), toolId] as const,
  review: (workspaceId: string, toolId: string, currentId: string, approvedId: string | null) =>
    [...upstreamsQueryKeys.toolAll(workspaceId), toolId, "review", currentId, approvedId] as const,
  versions: (workspaceId: string, toolId: string, page: number) =>
    [...upstreamsQueryKeys.toolAll(workspaceId), toolId, "fingerprints", page] as const,
};
