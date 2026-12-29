import { useAgent, useAgents } from "../../agents/index.ts";
import { ToolStatuses, useToolCount } from "../../tools/index.ts";
import { useAllUpstreams } from "../../upstreams/index.ts";
import type { SetupStep } from "../constants/setup-steps.ts";
import { findDoneSteps, type ISetupFacts } from "../lib/setup-progress.ts";
import { useSetupAgentKeys } from "./use-setup-agent-keys.ts";

export interface ISetupProgress extends ISetupFacts {
  readonly status: "loading" | "failed" | "known";
  /** Empty after a failure: what can't be read is never shown as done. */
  readonly done: readonly SetupStep[];
  readonly hasOtherAgents: boolean;
  readonly retry: () => void;
}

export interface ISetupProgressOptions {
  /** Reads the keys again when the window gets the focus. */
  readonly rereadKeysOnFocus?: boolean;
}

const FIRST_PAGE = 1;
const ACTIVE_TOOLS = { status: ToolStatuses.ACTIVE, upstreamId: null };

export function useSetupProgress(
  workspaceId: string,
  { rereadKeysOnFocus = false }: ISetupProgressOptions = {},
): ISetupProgress {
  const upstreamsQuery = useAllUpstreams(workspaceId);
  const activeToolsQuery = useToolCount(workspaceId, ACTIVE_TOOLS);
  const agentsQuery = useAgents(workspaceId, FIRST_PAGE);
  // The list starts with the oldest agent, which is the one that the setup is about.
  const agents = agentsQuery.data?.items.filter(({ archivedAt }) => archivedAt === null);
  const agentId = agents?.[0]?.id ?? null;
  const agentQuery = useAgent(workspaceId, agentId);
  const keysQuery = useSetupAgentKeys(workspaceId, agentId, rereadKeysOnFocus);

  const hasNoAgent = agents !== undefined && agentId === null;
  const facts: ISetupFacts = {
    upstreams: upstreamsQuery.data,
    activeToolCount: activeToolsQuery.data,
    agent: hasNoAgent ? null : agentQuery.data,
    keys: hasNoAgent ? [] : keysQuery.data?.items,
  };
  const queries = [
    upstreamsQuery,
    activeToolsQuery,
    agentsQuery,
    ...(agentId !== null ? [agentQuery, keysQuery] : []),
  ];

  function findStatus(): ISetupProgress["status"] {
    if (queries.some(({ isError }) => isError)) {
      return "failed";
    }
    return Object.values(facts).includes(undefined) ? "loading" : "known";
  }

  const status = findStatus();
  return {
    ...facts,
    status,
    done: status === "failed" ? [] : findDoneSteps(facts),
    hasOtherAgents: agents !== undefined && agents.length > 1,
    retry: () => {
      for (const query of queries) {
        void query.refetch();
      }
    },
  };
}
