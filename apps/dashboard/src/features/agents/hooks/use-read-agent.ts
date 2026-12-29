import { useQueryClient } from "@tanstack/react-query";
import type { IAgentDetail } from "../interfaces/agents.interfaces.ts";
import { agentsQueryKeys } from "./query-keys.ts";
import { useAgentsService } from "./use-agents-service.ts";

/** Reads the agent from the server now, and shows the answer everywhere. */
export function useReadAgent(workspaceId: string, agentId: string): () => Promise<IAgentDetail> {
  const queryClient = useQueryClient();
  const agentsService = useAgentsService();

  return async () => {
    // Security: not through the query, which joins a reload that is paused or began too early.
    const agent = await agentsService.getAgent(workspaceId, agentId);
    queryClient.setQueryData(agentsQueryKeys.agent(workspaceId, agentId), agent);
    return agent;
  };
}
