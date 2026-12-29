import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";
import { upstreamsQueryKeys } from "./query-keys.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export function useUpstreams(workspaceId: string, kind: UpstreamKind | null, page: number) {
  const upstreamsService = useUpstreamsService();

  return useQuery({
    queryKey: upstreamsQueryKeys.upstreams(workspaceId, kind, page),
    queryFn: ({ signal }) => upstreamsService.listUpstreams(workspaceId, kind, page, signal),
    retry: retryUnlessClientError,
  });
}
