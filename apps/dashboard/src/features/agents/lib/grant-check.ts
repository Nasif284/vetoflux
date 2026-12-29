import type {
  IAgentDetail,
  IAgentGrant,
  ISetAgentGrantInput,
} from "../interfaces/agents.interfaces.ts";

export function grantFor(agent: IAgentDetail, upstreamId: string): IAgentGrant | null {
  return agent.grants.find((grant) => grant.upstreamId === upstreamId) ?? null;
}

/** Whether the saved grant already allows exactly what the form asks for. */
export function isSameAccess(grant: IAgentGrant, input: ISetAgentGrantInput): boolean {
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
  readonly current: IAgentGrant | null;

  constructor(current: IAgentGrant | null) {
    super("GRANT_CHANGED");
    this.current = current;
  }
}

/** The current grant could not be read; nothing was sent. */
export class GrantUnknownError extends Error {}
