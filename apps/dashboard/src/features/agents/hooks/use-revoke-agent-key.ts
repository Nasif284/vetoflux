import { useMutation } from "@tanstack/react-query";
import type { IRevokeAgentKeyInput } from "../interfaces/agents.interfaces.ts";
import { useAgentsService } from "./use-agents-service.ts";
import { useRefreshAgents } from "./use-refresh-agents.ts";

export function useRevokeAgentKey(workspaceId: string, agentId: string) {
  const agentsService = useAgentsService();
  const { refreshKeys, refreshAfterFailure } = useRefreshAgents(workspaceId);

  return useMutation({
    mutationFn: (input: IRevokeAgentKeyInput) => agentsService.revokeAgentKey(workspaceId, input),
    onSuccess: () => refreshKeys(agentId),
    onError: (error) => refreshAfterFailure(error, agentId),
  });
}
