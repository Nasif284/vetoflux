import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IGrantedAgent } from "../repositories/upstream-grant.repository.port.ts";
import type { IUpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface IGetUpstreamInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  upstreamId: string;
}

export interface IGetUpstreamResult extends IUpstreamSummary {
  grantedAgents: IGrantedAgent[];
}

export interface IGetUpstream {
  execute(input: IGetUpstreamInput): Promise<IGetUpstreamResult>;
}

export const GET_UPSTREAM = Symbol("GetUpstream");
