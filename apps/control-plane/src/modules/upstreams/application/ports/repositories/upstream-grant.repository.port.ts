import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface GrantedAgent {
  agentId: string;
  agentName: string;
}

export interface UpstreamGrantRepository {
  countFor(upstreamId: UpstreamId): Promise<number>;

  grantedAgents(upstreamId: UpstreamId): Promise<GrantedAgent[]>;
}
