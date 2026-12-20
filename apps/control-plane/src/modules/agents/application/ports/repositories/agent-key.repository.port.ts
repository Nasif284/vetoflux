import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentKey } from "../../../domain/entities/agent-key.entity.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import type { AgentKeyHash } from "../../../domain/value-objects/agent-key-hash.value-object.ts";
import type { AgentKeyId } from "../../../domain/value-objects/agent-key-id.value-object.ts";

export interface AgentKeysPage {
  items: AgentKey[];
  totalItems: number;
}

// Security: the hash goes in on insert only; no method returns it and the entity cannot hold it.
export interface AgentKeyRepository {
  insert(key: AgentKey, hash: AgentKeyHash): Promise<void>;

  /** Number of the agent's keys that are neither revoked nor expired at `now`. */
  countActiveAt(agentId: AgentId, now: Date): Promise<number>;

  /** Null when missing or in another workspace; revoked and expired keys are returned. */
  findById(workspaceId: WorkspaceId, id: AgentKeyId): Promise<AgentKey | null>;

  /** Every key of the agent, newest first. */
  listByAgent(agentId: AgentId, pagination: Pagination): Promise<AgentKeysPage>;

  /** Keys of the agent that are neither revoked nor expired at `now`. */
  listActiveByAgent(agentId: AgentId, now: Date): Promise<AgentKey[]>;

  /** Stores a revocation; throws `AgentsErrors.keyAlreadyRevoked()` when the row was revoked first. */
  markRevoked(key: AgentKey): Promise<void>;
}
