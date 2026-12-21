import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  GrantedAgent,
  UpstreamGrantRepository,
} from "../../application/ports/repositories/upstream-grant.repository.port.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";

// agent_grants and agents belong to the agents module: read them only through its SQL functions.
export class PrismaUpstreamGrantRepository implements UpstreamGrantRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async countFor(upstreamId: UpstreamId): Promise<number> {
    const rows = await this.#tx.$queryRaw<{ count: number }[]>`
      SELECT upstreams_grant_count(${upstreamId.value}::uuid) AS count`;
    const count = rows[0]?.count;
    if (typeof count !== "number") {
      throw new Error("Grant count is missing.");
    }
    return count;
  }

  async grantedAgents(upstreamId: UpstreamId): Promise<GrantedAgent[]> {
    const rows = await this.#tx.$queryRaw<{ agentId: string; agentName: string }[]>`
      SELECT agent_id::text AS "agentId", agent_name AS "agentName"
      FROM upstreams_granted_agents(${upstreamId.value}::uuid)`;
    return rows.map((row) => ({ agentId: row.agentId, agentName: row.agentName }));
  }
}
