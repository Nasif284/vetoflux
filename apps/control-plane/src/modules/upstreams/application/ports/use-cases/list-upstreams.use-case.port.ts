import type { PageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { UpstreamKind } from "../../../domain/enums/upstream-kind.enum.ts";
import type { UpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface ListUpstreamsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  kind?: UpstreamKind;
  page?: number;
  limit?: number;
}

export interface ListUpstreamsResult extends PageInfo {
  items: UpstreamSummary[];
}

export interface ListUpstreams {
  execute(input: ListUpstreamsInput): Promise<ListUpstreamsResult>;
}

export const LIST_UPSTREAMS = Symbol("ListUpstreams");
