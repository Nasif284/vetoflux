import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface IGrantedAgent {
  agentId: string;
  agentName: string;
}

export interface IUpstreamGrantRepository {
  countFor(upstreamId: UpstreamId): Promise<number>;

  grantedAgents(upstreamId: UpstreamId): Promise<IGrantedAgent[]>;
}
