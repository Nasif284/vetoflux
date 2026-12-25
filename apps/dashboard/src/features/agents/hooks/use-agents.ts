import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { agentsQueryKeys } from "./query-keys.ts";
import { useAgentsService } from "./use-agents-service.ts";

export function useAgents(workspaceId: string, page: number) {
  const agentsService = useAgentsService();

  return useQuery({
    queryKey: agentsQueryKeys.agents(workspaceId, page),
    queryFn: ({ signal }) => agentsService.listAgents(workspaceId, page, signal),
    retry: retryUnlessClientError,
  });
}
