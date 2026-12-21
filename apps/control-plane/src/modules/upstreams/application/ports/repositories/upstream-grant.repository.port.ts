import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface GrantedAgent {
  agentId: string;
  agentName: string;
}

export interface UpstreamGrantRepository {
  /** Grants to the upstream held by non-archived agents (those are the ones that pin it). */
  countFor(upstreamId: UpstreamId): Promise<number>;

  /** Non-archived agents with a grant to the upstream. */
  grantedAgents(upstreamId: UpstreamId): Promise<GrantedAgent[]>;
}
