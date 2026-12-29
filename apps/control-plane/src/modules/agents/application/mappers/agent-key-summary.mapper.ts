import type { AgentKey } from "../../domain/entities/agent-key.entity.ts";
import type { IAgentKeySummary } from "../ports/use-cases/create-agent-key.use-case.port.ts";

export function toAgentKeySummary(key: AgentKey, now: Date): IAgentKeySummary {
  return {
    id: key.id.value,
    agentId: key.agentId.value,
    mode: key.mode,
    keyPrefix: key.prefix.value,
    expiresAt: key.expiresAt,
    lastUsedAt: key.lastUsedAt,
    revokedAt: key.revokedAt,
    revokeReason: key.revokeReason,
    createdAt: key.createdAt,
    state: key.stateAt(now),
  };
}
