import type { IPageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { UpstreamKind } from "../../../domain/enums/upstream-kind.enum.ts";
import type { IUpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface IListUpstreamsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  kind?: UpstreamKind;
  page?: number;
  limit?: number;
}

export interface IListUpstreamsResult extends IPageInfo {
  items: IUpstreamSummary[];
}

export interface IListUpstreams {
  execute(input: IListUpstreamsInput): Promise<IListUpstreamsResult>;
}

export const LIST_UPSTREAMS = Symbol("ListUpstreams");
