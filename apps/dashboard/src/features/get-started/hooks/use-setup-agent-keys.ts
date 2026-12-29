import { skipToken, useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { agentsQueryKeys, useAgentsService } from "../../agents/index.ts";

const FIRST_PAGE = 1;

/** The first page of the agent's keys, shared with its Keys tab. Nothing is asked without an id. */
export function useSetupAgentKeys(
  workspaceId: string,
  agentId: string | null,
  rereadOnFocus: boolean,
) {
  const agentsService = useAgentsService();

  return useQuery({
    queryKey: agentsQueryKeys.agentKeys(workspaceId, agentId ?? "none", FIRST_PAGE),
    queryFn:
      agentId === null
        ? skipToken
        : ({ signal }) => agentsService.listAgentKeys(workspaceId, agentId, FIRST_PAGE, signal),
    retry: retryUnlessClientError,
    refetchOnWindowFocus: rereadOnFocus ? "always" : false,
  });
}
