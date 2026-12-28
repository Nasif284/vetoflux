import type { AgentDetail, AgentGrant } from "../interfaces/agents.interfaces.ts";

export function grantFor(agent: AgentDetail, upstreamId: string): AgentGrant | null {
  return agent.grants.find((grant) => grant.upstreamId === upstreamId) ?? null;
}

/** The server has another grant than the one the form began with; nothing was sent. */
export class GrantChangedError extends Error {
  readonly current: AgentGrant | null;

  constructor(current: AgentGrant | null) {
    super("GRANT_CHANGED");
    this.current = current;
  }
}

/** The current grant could not be read; nothing was sent. */
export class GrantUnknownError extends Error {}
