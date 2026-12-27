import type { AddUpstreamInput } from "../interfaces/upstreams.interfaces.ts";
import { useCredentialMutation } from "./use-credential-mutation.ts";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export function useAddUpstream(workspaceId: string) {
  const upstreamsService = useUpstreamsService();
  const { refreshList, refreshAfterFailure } = useRefreshUpstreams(workspaceId);

  return useCredentialMutation({
    mutationFn: (input: AddUpstreamInput) => upstreamsService.addUpstream(workspaceId, input),
    // Not awaited: the page leaves for the new upstream at once.
    onSuccess: () => {
      void refreshList();
    },
    onError: (error) => refreshAfterFailure(error),
  });
}
