import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { upstreamsQueryKeys } from "./query-keys.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

/** Every upstream that is not archived, for names and filters. */
export function useAllUpstreams(workspaceId: string) {
  const upstreamsService = useUpstreamsService();

  return useQuery({
    queryKey: upstreamsQueryKeys.everyUpstream(workspaceId),
    queryFn: ({ signal }) => upstreamsService.listAllUpstreams(workspaceId, signal),
    retry: retryUnlessClientError,
  });
}
