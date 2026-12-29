import { useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { upstreamsQueryKeys } from "./query-keys.ts";

/** Reloads what a write may have changed; each call resolves when the fresh data is in. */
export function useRefreshUpstreams(workspaceId: string) {
  const queryClient = useQueryClient();

  async function refreshList(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: upstreamsQueryKeys.upstreamsAll(workspaceId) });
  }

  async function refreshUpstream(upstreamId: string): Promise<void> {
    await Promise.all([
      refreshList(),
      queryClient.invalidateQueries({
        queryKey: upstreamsQueryKeys.upstream(workspaceId, upstreamId),
      }),
    ]);
  }

  async function refreshTools(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: upstreamsQueryKeys.toolsAll(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: upstreamsQueryKeys.toolAll(workspaceId) }),
    ]);
  }

  async function refreshAfterArchive(upstreamId: string): Promise<void> {
    await Promise.all([
      refreshList(),
      refreshTools(),
      // Not fetched again: the answer would be a 404 on a page that is about to close.
      queryClient.invalidateQueries({
        queryKey: upstreamsQueryKeys.upstream(workspaceId, upstreamId),
        refetchType: "none",
      }),
    ]);
  }

  /** A 403 means that the role changed; a 404, 409 or lost answer that the upstream may have. */
  async function refreshAfterFailure(error: unknown, upstreamId?: string): Promise<void> {
    if (isLostAnswer(error)) {
      // Not awaited: without a connection the reload is slow, and the person should know now.
      void (upstreamId === undefined ? refreshList() : refreshUpstream(upstreamId));
      void refreshTools();
      return;
    }
    const classified = classifyError(error);
    if (classified.kind !== "api") {
      return;
    }
    const { status } = classified.error;
    if (status === 403) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.scope(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me }),
      ]);
    } else if (upstreamId !== undefined && (status === 404 || status === 409)) {
      await refreshUpstream(upstreamId);
    }
  }

  return {
    refreshList,
    refreshUpstream,
    refreshTools,
    refreshAfterArchive,
    refreshAfterFailure,
  };
}
