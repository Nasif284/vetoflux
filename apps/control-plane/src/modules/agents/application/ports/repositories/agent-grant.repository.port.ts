import type { AgentGrant } from "../../../domain/entities/agent-grant.entity.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface AgentGrantWithUpstreamName {
  grant: AgentGrant;
  upstreamName: string;
}

export interface AgentGrantRepository {
  /** The agent's grant to the upstream; null when there is none. */
  findFor(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null>;

  /** Inserts, or on an existing (agent, upstream) pair replaces the settings; returns the stored grant. */
  upsert(grant: AgentGrant): Promise<AgentGrant>;

  /** Deletes the agent's grant to the upstream; returns the deleted grant, or null when there was none. */
  remove(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null>;

  /** Every grant of the agent, with the upstream's name read across modules (spec §3.1). */
  listByAgentWithUpstreamNames(agentId: AgentId): Promise<AgentGrantWithUpstreamName[]>;
}
