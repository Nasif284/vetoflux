import { useMutation } from "@tanstack/react-query";
import { useToast } from "../../../shared/ui/use-toast.ts";
import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { syncedToast } from "../messages/sync.messages.ts";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export function useSyncTools(workspaceId: string) {
  const upstreamsService = useUpstreamsService();
  const { refreshUpstream, refreshTools, refreshAfterFailure } = useRefreshUpstreams(workspaceId);
  const showToast = useToast();

  return useMutation({
    mutationFn: ({ id }: Pick<IUpstreamSummary, "id" | "name">) =>
      upstreamsService.syncTools(workspaceId, id),
    onSuccess: (result, { name }) => {
      showToast(syncedToast(name, result));
    },
    onError: (error) => refreshAfterFailure(error),
    // Also after a failure: the upstream may be unreachable now, or the sync may have finished.
    onSettled: async (_result, _error, { id }) => {
      await Promise.all([refreshUpstream(id), refreshTools()]);
    },
  });
}
