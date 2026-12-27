import { skipToken, useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { upstreamsQueryKeys } from "./query-keys.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

/** `upstreamId` is null when the URL holds no valid id: then nothing is requested. */
export function useUpstream(workspaceId: string, upstreamId: string | null) {
  const upstreamsService = useUpstreamsService();

  return useQuery({
    queryKey: upstreamsQueryKeys.upstream(workspaceId, upstreamId),
    queryFn:
      upstreamId === null
        ? skipToken
        : ({ signal }) => upstreamsService.getUpstream(workspaceId, upstreamId, signal),
    retry: retryUnlessClientError,
  });
}
