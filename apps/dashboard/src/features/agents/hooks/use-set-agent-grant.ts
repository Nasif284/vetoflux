import { useMutation } from "@tanstack/react-query";
import type { SetAgentGrantInput } from "../interfaces/agents.interfaces.ts";
import { useAgentsService } from "./use-agents-service.ts";
import { useRefreshGrants } from "./use-refresh-grants.ts";

interface SetGrantVariables {
  readonly upstreamId: string;
  readonly input: SetAgentGrantInput;
}

export function useSetAgentGrant(workspaceId: string, agentId: string) {
  const agentsService = useAgentsService();
  const { refreshGrant, refreshAfterGrantFailure } = useRefreshGrants(workspaceId, agentId);

  return useMutation({
    mutationFn: ({ upstreamId, input }: SetGrantVariables) =>
      agentsService.setAgentGrant(workspaceId, agentId, upstreamId, input),
    onSuccess: (_result, { upstreamId }) => refreshGrant(upstreamId),
    onError: (error, { upstreamId }) => refreshAfterGrantFailure(error, upstreamId),
  });
}
