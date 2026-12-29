import type { ITestConnectionInput } from "../interfaces/upstreams.interfaces.ts";
import { useCredentialMutation } from "./use-credential-mutation.ts";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export function useTestConnection(workspaceId: string) {
  const upstreamsService = useUpstreamsService();
  const { refreshAfterFailure } = useRefreshUpstreams(workspaceId);

  return useCredentialMutation({
    mutationFn: (input: ITestConnectionInput) =>
      upstreamsService.testConnection(workspaceId, input),
    onError: (error) => refreshAfterFailure(error),
  });
}
