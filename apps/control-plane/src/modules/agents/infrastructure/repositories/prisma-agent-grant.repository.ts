import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IAgentGrantRepository,
  IAgentGrantWithUpstreamName,
  IGrantUsage,
} from "../../application/ports/repositories/agent-grant.repository.port.ts";
import type { AgentGrant } from "../../domain/entities/agent-grant.entity.ts";
import type { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import { AgentGrantMapper, type IAgentGrantRow } from "./mappers/agent-grant.mapper.ts";

export class PrismaAgentGrantRepository implements IAgentGrantRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findFor(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null> {
    const row = await this.#tx.agentGrant.findFirst({
      where: { agentId: agentId.value, upstreamId: upstreamId.value },
    });
    return row === null ? null : AgentGrantMapper.toDomain(row);
  }

  async upsert(grant: AgentGrant): Promise<AgentGrant> {
    const rows = await this.#tx.$queryRaw<IAgentGrantRow[]>`
      INSERT INTO agent_grants (id, workspace_id, agent_id, upstream_id, tool_scope,
                                allowed_tool_names, allowed_models, max_output_tokens,
                                created_by, created_at, updated_at)
      VALUES (${grant.id}::uuid, ${grant.workspaceId.value}::uuid, ${grant.agentId.value}::uuid,
              ${grant.upstreamId.value}::uuid, ${grant.toolScope},
              ${[...grant.allowedToolNames.values]}::text[], ${[...grant.allowedModels]}::text[],
              ${grant.maxOutputTokens}::integer, ${grant.createdBy?.value ?? null}::uuid,
              ${grant.createdAt}::timestamptz, ${grant.updatedAt}::timestamptz)
      ON CONFLICT (workspace_id, agent_id, upstream_id) DO UPDATE
        SET tool_scope = EXCLUDED.tool_scope,
            allowed_tool_names = EXCLUDED.allowed_tool_names,
            allowed_models = EXCLUDED.allowed_models,
            max_output_tokens = EXCLUDED.max_output_tokens,
            updated_at = EXCLUDED.updated_at
      RETURNING id::text AS "id", workspace_id::text AS "workspaceId",
                agent_id::text AS "agentId", upstream_id::text AS "upstreamId",
                tool_scope AS "toolScope", allowed_tool_names AS "allowedToolNames",
                allowed_models AS "allowedModels", max_output_tokens AS "maxOutputTokens",
                created_by::text AS "createdBy", created_at AS "createdAt",
                updated_at AS "updatedAt"`;
    const [row] = rows;
    if (row === undefined) {
      throw new Error("The upserted grant was not returned.");
    }
    return AgentGrantMapper.toDomain(row);
  }

  async usageIn(workspaceId: WorkspaceId): Promise<IGrantUsage> {
    const rows = await this.#tx.$queryRaw<IGrantUsage[]>`
      SELECT count(*)::integer AS "grants",
             COALESCE(sum(cardinality(g.allowed_tool_names)), 0)::integer AS "toolNames"
      FROM agent_grants AS g
      JOIN agents AS a ON a.workspace_id = g.workspace_id AND a.id = g.agent_id
      WHERE g.workspace_id = ${workspaceId.value}::uuid AND a.archived_at IS NULL`;
    return rows[0] ?? { grants: 0, toolNames: 0 };
  }

  async remove(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null> {
    const rows = await this.#tx.$queryRaw<IAgentGrantRow[]>`
      DELETE FROM agent_grants
      WHERE agent_id = ${agentId.value}::uuid AND upstream_id = ${upstreamId.value}::uuid
      RETURNING id::text AS "id", workspace_id::text AS "workspaceId",
                agent_id::text AS "agentId", upstream_id::text AS "upstreamId",
                tool_scope AS "toolScope", allowed_tool_names AS "allowedToolNames",
                allowed_models AS "allowedModels", max_output_tokens AS "maxOutputTokens",
                created_by::text AS "createdBy", created_at AS "createdAt",
                updated_at AS "updatedAt"`;
    const [row] = rows;
    return row === undefined ? null : AgentGrantMapper.toDomain(row);
  }

  async listByAgentWithUpstreamNames(agentId: AgentId): Promise<IAgentGrantWithUpstreamName[]> {
    const names = await this.#tx.$queryRaw<{ upstreamId: string; upstreamName: string }[]>`
      SELECT upstream_id::text AS "upstreamId", upstream_name AS "upstreamName"
      FROM agents_grant_upstream_names(${agentId.value}::uuid)`;
    const rows = await this.#tx.agentGrant.findMany({ where: { agentId: agentId.value } });
    const grants = new Map(rows.map((row) => [row.upstreamId, row]));
    return names.flatMap(({ upstreamId, upstreamName }) => {
      const row = grants.get(upstreamId);
      return row === undefined ? [] : [{ grant: AgentGrantMapper.toDomain(row), upstreamName }];
    });
  }
}
