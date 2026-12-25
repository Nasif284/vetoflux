import { workspacesQueryKeys } from "../../workspaces/index.ts";

export const agentsQueryKeys = {
  agents: (workspaceId: string, page: number) =>
    [...workspacesQueryKeys.scope(workspaceId), "agents", { page }] as const,
  agentsAll: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "agents"] as const,
  /** Also the root of the agent's keys, so refreshing it refreshes them. */
  agent: (workspaceId: string, agentId: string | null) =>
    [...workspacesQueryKeys.scope(workspaceId), "agent", agentId] as const,
  agentKeys: (workspaceId: string, agentId: string, page: number) =>
    [...workspacesQueryKeys.scope(workspaceId), "agent", agentId, "keys", page] as const,
  agentKeysAll: (workspaceId: string, agentId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "agent", agentId, "keys"] as const,
};
