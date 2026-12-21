import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";

// Security: a malformed id answers the same 404 as an unknown one or another workspace's.
export function checkedAgentId(raw: string): AgentId {
  try {
    return AgentId.create(raw);
  } catch {
    throw AgentsErrors.agentNotFound();
  }
}
