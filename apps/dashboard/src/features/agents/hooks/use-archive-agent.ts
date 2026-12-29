import { useMutation } from "@tanstack/react-query";
import { useAgentsService } from "./use-agents-service.ts";
import { useRefreshAgents } from "./use-refresh-agents.ts";

export function useArchiveAgent(workspaceId: string, agentId: string) {
  const agentsService = useAgentsService();
  const { refreshAgent, refreshAfterFailure } = useRefreshAgents(workspaceId);

  return useMutation({
    mutationFn: () => agentsService.archiveAgent(workspaceId, agentId),
    // Not awaited: the page leaves for the list at once, without first showing the archived agent.
    onSuccess: () => {
      void refreshAgent(agentId);
    },
    onError: (error) => refreshAfterFailure(error, agentId),
  });
}
