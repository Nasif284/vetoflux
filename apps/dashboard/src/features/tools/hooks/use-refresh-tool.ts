import { useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { toolsQueryKeys } from "./query-keys.ts";

/** Reloads what a write may have changed; each call resolves when the fresh data is in. */
export function useRefreshTool(workspaceId: string, toolId: string) {
  const queryClient = useQueryClient();

  async function refreshTool(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: toolsQueryKeys.toolsAll(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: toolsQueryKeys.tool(workspaceId, toolId) }),
    ]);
  }

  /** A 403 means that the role changed; a 404, a 409 or a lost answer that the tool may have. */
  async function refreshAfterFailure(error: unknown): Promise<void> {
    if (isLostAnswer(error)) {
      // Not awaited: without a connection the reload is slow, and the person should know now.
      void refreshTool();
      return;
    }
    const classified = classifyError(error);
    if (classified.kind === "api" && classified.error.status === 403) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.scope(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me }),
      ]);
      return;
    }
    await refreshTool();
  }

  return { refreshTool, refreshAfterFailure };
}
