import { skipToken, useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { agentsQueryKeys } from "./query-keys.ts";
import { useAgentsService } from "./use-agents-service.ts";

/** `agentId` is null when the URL holds no valid id: then nothing is requested. */
export function useAgent(workspaceId: string, agentId: string | null) {
  const agentsService = useAgentsService();

  return useQuery({
    queryKey: agentsQueryKeys.agent(workspaceId, agentId),
    queryFn:
      agentId === null
        ? skipToken
        : ({ signal }) => agentsService.getAgent(workspaceId, agentId, signal),
    retry: retryUnlessClientError,
  });
}
