import type { AgentGrant } from "../../../domain/entities/agent-grant.entity.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";

export interface AgentGrantWithUpstreamName {
  grant: AgentGrant;
  upstreamName: string;
}

export interface AgentGrantRepository {
  /** Every grant of the agent, with the upstream's name read across modules (spec §3.1). */
  listByAgentWithUpstreamNames(agentId: AgentId): Promise<AgentGrantWithUpstreamName[]>;
}
