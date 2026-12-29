import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { isUniqueViolationOf } from "../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IAgentRepository,
  IAgentsPage,
} from "../../application/ports/repositories/agent.repository.port.ts";
import type { Agent } from "../../domain/entities/agent.entity.ts";
import {
  AgentListFilters,
  type AgentListFilter,
} from "../../domain/enums/agent-list-filter.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import { AgentMapper } from "./mappers/agent.mapper.ts";

const LIVE_NAME_UNIQUE_INDEX = "uq_agents__workspace_id__name__live";

function listWhere(
  workspaceId: WorkspaceId,
  status: AgentListFilter | null,
): Prisma.AgentWhereInput {
  if (status === AgentListFilters.ARCHIVED) {
    return { workspaceId: workspaceId.value, archivedAt: { not: null } };
  }
  return {
    workspaceId: workspaceId.value,
    archivedAt: null,
    ...(status === null ? {} : { status }),
  };
}

export class PrismaAgentRepository implements IAgentRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async insert(agent: Agent): Promise<void> {
    const { limits } = agent;
    try {
      await this.#tx.$executeRaw`
        INSERT INTO agents (id, workspace_id, name, description, environment, status,
                            daily_budget_micros, session_budget_micros, max_identical_calls,
                            loop_window_seconds, max_calls_per_minute, max_calls_per_day,
                            created_by, updated_by, created_at, updated_at, version)
        VALUES (${agent.id.value}::uuid, ${agent.workspaceId.value}::uuid, ${agent.name.value},
                ${agent.description.value}, ${agent.environment}, ${agent.status},
                ${limits.dailyBudgetMicros}::bigint, ${limits.sessionBudgetMicros}::bigint,
                ${limits.maxIdenticalCalls}, ${limits.loopWindowSeconds},
                ${limits.maxCallsPerMinute}, ${limits.maxCallsPerDay},
                ${agent.createdBy?.value ?? null}::uuid, ${agent.updatedBy?.value ?? null}::uuid,
                ${agent.createdAt}::timestamptz, ${agent.updatedAt}::timestamptz,
                ${agent.version})`;
    } catch (error) {
      if (isUniqueViolationOf(error, LIVE_NAME_UNIQUE_INDEX)) {
        // Security: no `cause`, so the database's message never reaches a log or a response.
        throw AgentsErrors.agentNameTaken();
      }
      throw error;
    }
  }

  async findById(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null> {
    const row = await this.#tx.agent.findFirst({
      where: { id: id.value, workspaceId: workspaceId.value },
    });
    return row === null ? null : AgentMapper.toDomain(row);
  }

  async findForUpdate(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null> {
    // Prisma has no FOR UPDATE, so lock, then read. The lock is held until the transaction ends.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM agents
      WHERE id = ${id.value}::uuid AND workspace_id = ${workspaceId.value}::uuid
      FOR UPDATE`;
    if (locked.length === 0) {
      return null;
    }
    return this.findById(workspaceId, id);
  }

  async list(
    workspaceId: WorkspaceId,
    filter: { status: AgentListFilter | null },
    pagination: Pagination,
  ): Promise<IAgentsPage> {
    const where = listWhere(workspaceId, filter.status);
    const rows = await this.#tx.agent.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: pagination.offset,
      take: pagination.limit,
    });
    const totalItems = await this.#tx.agent.count({ where });
    return { items: rows.map((row) => AgentMapper.toDomain(row)), totalItems };
  }

  async update(agent: Agent): Promise<void> {
    const { limits } = agent;
    const result = await this.#tx.agent.updateMany({
      where: { id: agent.id.value, workspaceId: agent.workspaceId.value },
      data: {
        description: agent.description.value,
        environment: agent.environment,
        status: agent.status,
        dailyBudgetMicros:
          limits.dailyBudgetMicros === null ? null : BigInt(limits.dailyBudgetMicros),
        sessionBudgetMicros:
          limits.sessionBudgetMicros === null ? null : BigInt(limits.sessionBudgetMicros),
        maxIdenticalCalls: limits.maxIdenticalCalls,
        loopWindowSeconds: limits.loopWindowSeconds,
        maxCallsPerMinute: limits.maxCallsPerMinute,
        maxCallsPerDay: limits.maxCallsPerDay,
        updatedBy: agent.updatedBy?.value ?? null,
        updatedAt: agent.updatedAt,
        archivedAt: agent.archivedAt,
        version: agent.version,
      },
    });
    if (result.count !== 1) {
      throw new Error("The agent to update was not found.");
    }
  }
}
