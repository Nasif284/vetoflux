import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface GrantedAgent {
  agentId: string;
  agentName: string;
}

export interface UpstreamGrantRepository {
  /** Every grant to the upstream, archived agents included. */
  countFor(upstreamId: UpstreamId): Promise<number>;

  /** Non-archived agents with a grant to the upstream. */
  grantedAgents(upstreamId: UpstreamId): Promise<GrantedAgent[]>;
}
