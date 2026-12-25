import { useMutation } from "@tanstack/react-query";
import type { CreateAgentKeyInput, CreatedAgentKey } from "../interfaces/agents.interfaces.ts";
import { useAgentsService } from "./use-agents-service.ts";
import { useRefreshAgents } from "./use-refresh-agents.ts";

export interface CreateAgentKeyHandlers {
  readonly onCreated: (key: CreatedAgentKey) => void;
  readonly onFailed: (error: unknown) => void;
}

export function useCreateAgentKey(workspaceId: string, agentId: string) {
  const agentsService = useAgentsService();
  const { refreshKeys, refreshAfterFailure } = useRefreshAgents(workspaceId);

  const { mutate, reset, isPending } = useMutation({
    mutationFn: (input: CreateAgentKeyInput) =>
      agentsService.createAgentKey(workspaceId, agentId, input),
    // Security: with the reset below, the full key leaves the mutation cache at once.
    gcTime: 0,
    onError: (error) => refreshAfterFailure(error, agentId),
    // Also after a failure: a lost answer may have left a key that nobody has seen.
    onSettled: () => {
      void refreshKeys(agentId);
    },
  });

  function createKey(
    input: CreateAgentKeyInput,
    { onCreated, onFailed }: CreateAgentKeyHandlers,
  ): void {
    mutate(input, {
      onSuccess: onCreated,
      onError: onFailed,
      onSettled: reset,
    });
  }

  return { createKey, isPending };
}
