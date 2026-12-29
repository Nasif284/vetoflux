import { skipToken, useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { toolsQueryKeys } from "./query-keys.ts";
import { useToolsService } from "./use-tools-service.ts";

/** Every tool of one upstream, or an error: never a part of the list. Null asks for nothing. */
export function useUpstreamTools(workspaceId: string, upstreamId: string | null) {
  const toolsService = useToolsService();

  return useQuery({
    queryKey: toolsQueryKeys.ofUpstream(workspaceId, upstreamId),
    queryFn:
      upstreamId === null
        ? skipToken
        : ({ signal }) => toolsService.listUpstreamTools(workspaceId, upstreamId, signal),
    retry: retryUnlessClientError,
  });
}
