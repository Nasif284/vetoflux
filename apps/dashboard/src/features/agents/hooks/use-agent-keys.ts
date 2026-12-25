import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { agentsQueryKeys } from "./query-keys.ts";
import { useAgentsService } from "./use-agents-service.ts";

export function useAgentKeys(workspaceId: string, agentId: string, page: number) {
  const agentsService = useAgentsService();

  return useQuery({
    queryKey: agentsQueryKeys.agentKeys(workspaceId, agentId, page),
    queryFn: ({ signal }) => agentsService.listAgentKeys(workspaceId, agentId, page, signal),
    retry: retryUnlessClientError,
  });
}
