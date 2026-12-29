import { useMutation } from "@tanstack/react-query";
import type { IUpdateAgentInput } from "../interfaces/agents.interfaces.ts";
import { useAgentsService } from "./use-agents-service.ts";
import { useRefreshAgents } from "./use-refresh-agents.ts";

export function useUpdateAgent(workspaceId: string, agentId: string) {
  const agentsService = useAgentsService();
  const { refreshAgent, refreshAfterFailure } = useRefreshAgents(workspaceId);

  return useMutation({
    mutationFn: (input: IUpdateAgentInput) =>
      agentsService.updateAgent(workspaceId, agentId, input),
    onSuccess: () => refreshAgent(agentId),
    onError: (error) => refreshAfterFailure(error, agentId),
  });
}
