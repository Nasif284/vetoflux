import { useMutation } from "@tanstack/react-query";
import { useAgentsService } from "./use-agents-service.ts";
import { useRefreshGrants } from "./use-refresh-grants.ts";

export function useRemoveAgentGrant(workspaceId: string, agentId: string) {
  const agentsService = useAgentsService();
  const { refreshGrant, refreshAfterGrantFailure } = useRefreshGrants(workspaceId, agentId);

  return useMutation({
    mutationFn: (upstreamId: string) =>
      agentsService.removeAgentGrant(workspaceId, agentId, upstreamId),
    onSuccess: (_result, upstreamId) => refreshGrant(upstreamId),
    onError: (error, upstreamId) => refreshAfterGrantFailure(error, upstreamId),
  });
}
