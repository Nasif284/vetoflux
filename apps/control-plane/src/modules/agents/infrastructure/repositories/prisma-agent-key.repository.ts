import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  AgentKeyRepository,
  AgentKeysPage,
} from "../../application/ports/repositories/agent-key.repository.port.ts";
import type { AgentKey } from "../../domain/entities/agent-key.entity.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import type { AgentKeyHash } from "../../domain/value-objects/agent-key-hash.value-object.ts";
import type { AgentKeyId } from "../../domain/value-objects/agent-key-id.value-object.ts";
import { AGENT_KEY_SELECT, AgentKeyMapper } from "./mappers/agent-key.mapper.ts";

// The same rule as AgentKey.isActiveAt: not revoked, and no expiry or one after `now`.
function activeAt(agentId: AgentId, now: Date): Prisma.AgentKeyWhereInput {
  return {
    agentId: agentId.value,
    revokedAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}

export class PrismaAgentKeyRepository implements AgentKeyRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async insert(key: AgentKey, hash: AgentKeyHash): Promise<void> {
    // Security: raw INSERT with no RETURNING; s4_app may write key_hash but never read it back.
    await this.#tx.$executeRaw`
      INSERT INTO agent_keys (id, workspace_id, agent_id, mode, key_prefix, key_hash, expires_at,
                              created_by, created_at)
      VALUES (${key.id.value}::uuid, ${key.workspaceId.value}::uuid, ${key.agentId.value}::uuid,
              ${key.mode}, ${key.prefix.value}, ${hash.bytes()}::bytea,
              ${key.expiresAt}::timestamptz, ${key.createdBy?.value ?? null}::uuid,
              ${key.createdAt}::timestamptz)`;
  }

  countActiveAt(agentId: AgentId, now: Date): Promise<number> {
    return this.#tx.agentKey.count({ where: activeAt(agentId, now) });
  }

  async findById(workspaceId: WorkspaceId, id: AgentKeyId): Promise<AgentKey | null> {
    const row = await this.#tx.agentKey.findFirst({
      where: { id: id.value, workspaceId: workspaceId.value },
      select: AGENT_KEY_SELECT,
    });
    return row === null ? null : AgentKeyMapper.toDomain(row);
  }

  async listByAgent(agentId: AgentId, pagination: Pagination): Promise<AgentKeysPage> {
    const where = { agentId: agentId.value };
    const rows = await this.#tx.agentKey.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: pagination.offset,
      take: pagination.limit,
      select: AGENT_KEY_SELECT,
    });
    const totalItems = await this.#tx.agentKey.count({ where });
    return { items: rows.map((row) => AgentKeyMapper.toDomain(row)), totalItems };
  }

  async listActiveByAgent(agentId: AgentId, now: Date): Promise<AgentKey[]> {
    const rows = await this.#tx.agentKey.findMany({
      where: activeAt(agentId, now),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: AGENT_KEY_SELECT,
    });
    return rows.map((row) => AgentKeyMapper.toDomain(row));
  }

  async markRevoked(key: AgentKey): Promise<void> {
    if (key.revokedAt === null || key.revokedBy === null || key.revokeReason === null) {
      throw new Error("The key to store is not revoked.");
    }
    // agent_key_revoke_once matches only unrevoked rows: zero rows means a parallel revoke won.
    const result = await this.#tx.agentKey.updateMany({
      where: { id: key.id.value, workspaceId: key.workspaceId.value, revokedAt: null },
      data: {
        revokedAt: key.revokedAt,
        revokedBy: key.revokedBy.value,
        revokeReason: key.revokeReason,
      },
    });
    if (result.count !== 1) {
      throw AgentsErrors.keyAlreadyRevoked();
    }
  }
}
