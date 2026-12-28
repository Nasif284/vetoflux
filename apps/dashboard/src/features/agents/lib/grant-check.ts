import type {
  AgentDetail,
  AgentGrant,
  SetAgentGrantInput,
} from "../interfaces/agents.interfaces.ts";

export function grantFor(agent: AgentDetail, upstreamId: string): AgentGrant | null {
  return agent.grants.find((grant) => grant.upstreamId === upstreamId) ?? null;
}

/** Whether the saved grant already allows exactly what the form asks for. */
export function isSameAccess(grant: AgentGrant, input: SetAgentGrantInput): boolean {
  const names = new Set(input.allowedToolNames ?? []);
  return (
    grant.toolScope === input.toolScope &&
    grant.maxOutputTokens === (input.maxOutputTokens ?? null) &&
    grant.allowedToolNames.length === names.size &&
    grant.allowedToolNames.every((name) => names.has(name))
  );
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
