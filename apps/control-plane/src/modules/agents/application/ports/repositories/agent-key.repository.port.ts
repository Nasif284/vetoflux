import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentKey } from "../../../domain/entities/agent-key.entity.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import type { AgentKeyHash } from "../../../domain/value-objects/agent-key-hash.value-object.ts";
import type { AgentKeyId } from "../../../domain/value-objects/agent-key-id.value-object.ts";

export interface IAgentKeysPage {
  items: AgentKey[];
  totalItems: number;
}

// Security: the hash goes in on insert only; no method returns it and the entity cannot hold it.
export interface IAgentKeyRepository {
  insert(key: AgentKey, hash: AgentKeyHash): Promise<void>;

  countActiveAt(agentId: AgentId, now: Date): Promise<number>;

  findById(workspaceId: WorkspaceId, id: AgentKeyId): Promise<AgentKey | null>;

  listByAgent(agentId: AgentId, pagination: Pagination): Promise<IAgentKeysPage>;

  listActiveByAgent(agentId: AgentId, now: Date): Promise<AgentKey[]>;

  markRevoked(key: AgentKey): Promise<void>;
}
