import { useMutation } from "@tanstack/react-query";
import type {
  IAgentDetail,
  IAgentGrant,
  ISetAgentGrantInput,
} from "../interfaces/agents.interfaces.ts";
import {
  GrantChangedError,
  grantFor,
  GrantUnknownError,
  isSameAccess,
} from "../lib/grant-check.ts";
import { useAgentsService } from "./use-agents-service.ts";
import { useReadAgent } from "./use-read-agent.ts";
import { useRefreshGrants } from "./use-refresh-grants.ts";

interface ISetGrantVariables {
  readonly upstreamId: string;
  readonly input: ISetAgentGrantInput;
  /** The grant that the form began with; null for a new one. */
  readonly shown: IAgentGrant | null;
}

export function useSetAgentGrant(workspaceId: string, agentId: string) {
  const agentsService = useAgentsService();
  const readAgent = useReadAgent(workspaceId, agentId);
  const { refreshGrant, refreshAfterGrantFailure } = useRefreshGrants(workspaceId, agentId);

  async function readCurrent(): Promise<IAgentDetail> {
    try {
      return await readAgent();
    } catch {
      throw new GrantUnknownError();
    }
  }

  return useMutation({
    mutationFn: async ({ upstreamId, input, shown }: ISetGrantVariables): Promise<void> => {
      const current = grantFor(await readCurrent(), upstreamId);
      // Security: the API has no version here, so an old form could bring removed access back.
      if (current?.updatedAt !== shown?.updatedAt) {
        if (current !== null && isSameAccess(current, input)) {
          // Already saved, as by an earlier try whose answer was lost.
          return;
        }
        throw new GrantChangedError(current);
      }
      await agentsService.setAgentGrant(workspaceId, agentId, upstreamId, input);
    },
    onSuccess: (_result, { upstreamId }) => refreshGrant(upstreamId),
    onError: (error, { upstreamId }) => refreshAfterGrantFailure(error, upstreamId),
  });
}
