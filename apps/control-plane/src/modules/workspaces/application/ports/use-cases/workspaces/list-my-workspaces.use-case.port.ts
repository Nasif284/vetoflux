import type { PageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { MyWorkspace } from "../../repositories/membership.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface ListMyWorkspacesInput {
  userId: UserId;
  page?: number;
  limit?: number;
}

export interface ListMyWorkspacesResult extends PageInfo {
  items: MyWorkspace[];
}

export interface ListMyWorkspaces {
  execute(input: ListMyWorkspacesInput): Promise<ListMyWorkspacesResult>;
}

export const LIST_MY_WORKSPACES = Symbol("ListMyWorkspaces");
