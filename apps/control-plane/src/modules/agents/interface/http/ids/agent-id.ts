import { AgentsErrors } from "../../../domain/errors/agents.errors.ts";

const AGENT_ID = /^agt_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function toPublicAgentId(uuid: string): string {
  return `agt_${uuid}`;
}

// Security: a malformed id answers the same 404 as an unknown one, and never echoes the input.
export function parseAgentId(raw: string): string {
  const uuid = AGENT_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw AgentsErrors.agentNotFound();
  }
  return uuid;
}
