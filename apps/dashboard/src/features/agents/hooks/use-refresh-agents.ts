import { useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { agentsQueryKeys } from "./query-keys.ts";

/** Reloads what a write may have changed; each call resolves when the fresh data is in. */
export function useRefreshAgents(workspaceId: string) {
  const queryClient = useQueryClient();

  async function refreshList(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: agentsQueryKeys.agentsAll(workspaceId) });
  }

  async function refreshAgent(agentId: string): Promise<void> {
    await Promise.all([
      refreshList(),
      queryClient.invalidateQueries({ queryKey: agentsQueryKeys.agent(workspaceId, agentId) }),
    ]);
  }

  async function refreshKeys(agentId: string): Promise<void> {
    await queryClient.invalidateQueries({
      queryKey: agentsQueryKeys.agentKeysAll(workspaceId, agentId),
    });
  }

  /** A 403 means that the role changed; a 404 or 409 that the agent did. */
  async function refreshAfterFailure(error: unknown, agentId?: string): Promise<void> {
    const classified = classifyError(error);
    if (classified.kind !== "api") {
      return;
    }
    const { status } = classified.error;
    if (status === 403) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.scope(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me }),
      ]);
    } else if (agentId !== undefined && (status === 404 || status === 409)) {
      await refreshAgent(agentId);
    }
  }

  return { refreshList, refreshAgent, refreshKeys, refreshAfterFailure };
}
