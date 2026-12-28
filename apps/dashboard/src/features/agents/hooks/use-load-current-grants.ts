import { useMutation } from "@tanstack/react-query";
import { useReadAgent } from "./use-read-agent.ts";

/** Before a grant form opens: Save replaces the whole grant, so the form can't start from old data. */
export function useLoadCurrentGrants(workspaceId: string, agentId: string) {
  return useMutation({ mutationFn: useReadAgent(workspaceId, agentId) });
}
