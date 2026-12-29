import type { IAddUpstreamInput, IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { useCredentialMutation } from "./use-credential-mutation.ts";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

/** `onSaved` runs even when the form is gone by the time the answer arrives. */
export function useAddUpstream(
  workspaceId: string,
  onSaved?: (upstream: IUpstreamSummary) => void,
) {
  const upstreamsService = useUpstreamsService();
  const { refreshList, refreshAfterFailure } = useRefreshUpstreams(workspaceId);

  return useCredentialMutation({
    mutationFn: (input: IAddUpstreamInput) => upstreamsService.addUpstream(workspaceId, input),
    // Not awaited: the page leaves for the new upstream at once.
    onSuccess: (upstream) => {
      void refreshList();
      onSaved?.(upstream);
    },
    onError: (error) => refreshAfterFailure(error),
  });
}
