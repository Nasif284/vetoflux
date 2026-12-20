import type { AgentKey } from "../../../domain/entities/agent-key.entity.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";

// Security: no method returns the key hash; the entity cannot even hold one.
export interface AgentKeyRepository {
  /** Keys of the agent that are neither revoked nor expired at `now`. */
  listActiveByAgent(agentId: AgentId, now: Date): Promise<AgentKey[]>;

  /** Stores the revocation fields of a key revoked by `AgentKey.revoke`. */
  markRevoked(key: AgentKey): Promise<void>;
}
