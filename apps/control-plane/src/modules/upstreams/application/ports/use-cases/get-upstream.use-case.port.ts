import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { GrantedAgent } from "../repositories/upstream-grant.repository.port.ts";
import type { UpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface GetUpstreamInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  upstreamId: string;
}

export interface GetUpstreamResult extends UpstreamSummary {
  grantedAgents: GrantedAgent[];
}

export interface GetUpstream {
  execute(input: GetUpstreamInput): Promise<GetUpstreamResult>;
}

export const GET_UPSTREAM = Symbol("GetUpstream");
