import { useMutation } from "@tanstack/react-query";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export function useArchiveUpstream(workspaceId: string, upstreamId: string) {
  const upstreamsService = useUpstreamsService();
  const { refreshAfterArchive, refreshAfterFailure } = useRefreshUpstreams(workspaceId);

  return useMutation({
    mutationFn: () => upstreamsService.archiveUpstream(workspaceId, upstreamId),
    // Not awaited: the page leaves for the list at once.
    onSuccess: () => {
      void refreshAfterArchive(upstreamId);
    },
    onError: (error) => refreshAfterFailure(error, upstreamId),
  });
}
