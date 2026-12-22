import type { AgentGrant } from "../../../domain/entities/agent-grant.entity.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface AgentGrantWithUpstreamName {
  grant: AgentGrant;
  upstreamName: string;
}

export interface AgentGrantRepository {
  findFor(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null>;

  upsert(grant: AgentGrant): Promise<AgentGrant>;

  remove(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null>;

  listByAgentWithUpstreamNames(agentId: AgentId): Promise<AgentGrantWithUpstreamName[]>;
}
