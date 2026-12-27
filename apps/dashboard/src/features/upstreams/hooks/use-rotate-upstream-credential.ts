import type { UpstreamAuthInput } from "../interfaces/upstreams.interfaces.ts";
import { useCredentialMutation } from "./use-credential-mutation.ts";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export function useRotateUpstreamCredential(workspaceId: string, upstreamId: string) {
  const upstreamsService = useUpstreamsService();
  const { refreshUpstream, refreshAfterFailure } = useRefreshUpstreams(workspaceId);

  return useCredentialMutation({
    mutationFn: (input: UpstreamAuthInput) =>
      upstreamsService.rotateCredential(workspaceId, upstreamId, input),
    onSuccess: () => refreshUpstream(upstreamId),
    onError: (error) => refreshAfterFailure(error, upstreamId),
  });
}
