import { workspacesQueryKeys } from "../../workspaces/index.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export const upstreamsQueryKeys = {
  upstreams: (workspaceId: string, kind: UpstreamKind | null, page: number) =>
    [...workspacesQueryKeys.scope(workspaceId), "upstreams", { kind, page }] as const,
  upstreamsAll: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "upstreams"] as const,
  everyUpstream: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "upstreams", "all"] as const,
  upstream: (workspaceId: string, upstreamId: string | null) =>
    [...workspacesQueryKeys.scope(workspaceId), "upstream", upstreamId] as const,
  /** Roots of the tool lists and tool pages: a change to an upstream can change its tools. */
  toolsAll: (workspaceId: string) => [...workspacesQueryKeys.scope(workspaceId), "tools"] as const,
  toolAll: (workspaceId: string) => [...workspacesQueryKeys.scope(workspaceId), "tool"] as const,
};
