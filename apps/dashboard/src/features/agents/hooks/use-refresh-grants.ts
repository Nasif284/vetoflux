import { useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import { toolsQueryKeys } from "../../tools/index.ts";
import { upstreamsQueryKeys } from "../../upstreams/index.ts";
import { useRefreshAgents } from "./use-refresh-agents.ts";

/** A grant shows on the agent and on the upstream, so both reload after a write. */
export function useRefreshGrants(workspaceId: string, agentId: string) {
  const queryClient = useQueryClient();
  const { refreshAgent, refreshAfterFailure } = useRefreshAgents(workspaceId);

  async function refreshGrant(upstreamId: string): Promise<void> {
    await Promise.all([
      refreshAgent(agentId),
      queryClient.invalidateQueries({
        queryKey: upstreamsQueryKeys.upstream(workspaceId, upstreamId),
      }),
    ]);
  }

  /** A 400 can mean that the tools changed, and a 404 that the upstream is gone. */
  async function refreshAfterGrantFailure(error: unknown, upstreamId: string): Promise<void> {
    if (isLostAnswer(error)) {
      // Not awaited: without a connection the reload is slow, and the person should know now.
      void refreshGrant(upstreamId);
      return;
    }
    await refreshAfterFailure(error, agentId);
    const classified = classifyError(error);
    if (classified.kind !== "api") {
      return;
    }
    if (classified.error.status === 400) {
      await queryClient.invalidateQueries({
        queryKey: toolsQueryKeys.ofUpstream(workspaceId, upstreamId),
      });
    } else if (classified.error.status === 404) {
      await queryClient.invalidateQueries({
        queryKey: upstreamsQueryKeys.upstreamsAll(workspaceId),
      });
    }
  }

  return { refreshGrant, refreshAfterGrantFailure };
}
