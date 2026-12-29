import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentGrant } from "../../../domain/entities/agent-grant.entity.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface IAgentGrantWithUpstreamName {
  grant: AgentGrant;
  upstreamName: string;
}

/** The grants of all agents that are not archived. */
export interface IGrantUsage {
  grants: number;
  toolNames: number;
}

export interface IAgentGrantRepository {
  findFor(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null>;

  upsert(grant: AgentGrant): Promise<AgentGrant>;

  usageIn(workspaceId: WorkspaceId): Promise<IGrantUsage>;

  remove(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null>;

  listByAgentWithUpstreamNames(agentId: AgentId): Promise<IAgentGrantWithUpstreamName[]>;
}
