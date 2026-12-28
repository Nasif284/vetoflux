import type { AgentDetail, AgentKeySummary } from "../../agents/index.ts";
import { UpstreamKinds, type UpstreamSummary } from "../../upstreams/index.ts";
import { SETUP_STEP_VALUES, type SetupStep, SetupSteps } from "../constants/setup-steps.ts";

/** `undefined` means not known yet, which never counts as done. */
export interface SetupFacts {
  readonly upstreams: readonly UpstreamSummary[] | undefined;
  readonly activeToolCount: number | undefined;
  /** Null when the workspace has no agent. */
  readonly agent: AgentDetail | null | undefined;
  readonly keys: readonly AgentKeySummary[] | undefined;
}

export function isActiveKey({ state }: AgentKeySummary): boolean {
  return state === "active";
}

function isStepDone(step: SetupStep, { upstreams, activeToolCount, agent, keys }: SetupFacts) {
  switch (step) {
    case SetupSteps.CONNECT_UPSTREAM:
      return upstreams !== undefined && upstreams.length > 0;
    case SetupSteps.REVIEW_TOOLS:
      return (
        (activeToolCount !== undefined && activeToolCount > 0) ||
        (upstreams !== undefined &&
          upstreams.length > 0 &&
          upstreams.every(({ kind }) => kind !== UpstreamKinds.MCP_REMOTE))
      );
    case SetupSteps.AGENT_AND_KEY:
      return (
        agent !== undefined &&
        agent !== null &&
        agent.grants.length > 0 &&
        keys !== undefined &&
        keys.some(isActiveKey)
      );
    case SetupSteps.CONNECT_CODE:
      return keys !== undefined && keys.some(({ lastUsedAt }) => lastUsedAt !== null);
  }
}

export function findDoneSteps(facts: SetupFacts): readonly SetupStep[] {
  return SETUP_STEP_VALUES.filter((step) => isStepDone(step, facts));
}

/** The last step when all are done. */
export function firstUnfinishedStep(done: readonly SetupStep[]): SetupStep {
  return SETUP_STEP_VALUES.find((step) => !done.includes(step)) ?? SetupSteps.CONNECT_CODE;
}

/** The newest use of any of the keys, as an ISO date and time. */
export function lastUse(keys: readonly AgentKeySummary[]): string | null {
  return keys.reduce<string | null>(
    (latest, { lastUsedAt }) =>
      lastUsedAt !== null && (latest === null || Date.parse(lastUsedAt) > Date.parse(latest))
        ? lastUsedAt
        : latest,
    null,
  );
}

export function oldestRemoteUpstream(
  upstreams: readonly UpstreamSummary[],
): UpstreamSummary | undefined {
  return upstreams
    .filter(({ kind }) => kind === UpstreamKinds.MCP_REMOTE)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
}
