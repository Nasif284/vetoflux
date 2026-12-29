import { useMutation } from "@tanstack/react-query";
import type { ICreateAgentInput } from "../interfaces/agents.interfaces.ts";
import { useAgentsService } from "./use-agents-service.ts";
import { useRefreshAgents } from "./use-refresh-agents.ts";

export function useCreateAgent(workspaceId: string) {
  const agentsService = useAgentsService();
  const { refreshList, refreshAfterFailure } = useRefreshAgents(workspaceId);

  return useMutation({
    mutationFn: (input: ICreateAgentInput) => agentsService.createAgent(workspaceId, input),
    onSuccess: () => refreshList(),
    onError: (error) => refreshAfterFailure(error),
  });
}
