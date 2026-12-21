import { AgentsErrors } from "../../../domain/errors/agents.errors.ts";

const AGENT_KEY_ID = /^key_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function toPublicAgentKeyId(uuid: string): string {
  return `key_${uuid}`;
}

// Security: a malformed id answers the same 404 as an unknown one, and never echoes the input.
export function parseAgentKeyId(raw: string): string {
  const uuid = AGENT_KEY_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw AgentsErrors.keyNotFound();
  }
  return uuid;
}
