import type { IUpdateUpstreamInput } from "../interfaces/upstreams.interfaces.ts";
import { useCredentialMutation } from "./use-credential-mutation.ts";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export function useUpdateUpstream(workspaceId: string, upstreamId: string) {
  const upstreamsService = useUpstreamsService();
  const { refreshUpstream, refreshTools, refreshAfterFailure } = useRefreshUpstreams(workspaceId);

  return useCredentialMutation({
    mutationFn: (input: IUpdateUpstreamInput) =>
      upstreamsService.updateUpstream(workspaceId, upstreamId, input),
    onSuccess: async (_upstream, input) => {
      if (input.baseUrl !== undefined) {
        void refreshTools();
      }
      await refreshUpstream(upstreamId);
    },
    onError: (error) => refreshAfterFailure(error, upstreamId),
  });
}
