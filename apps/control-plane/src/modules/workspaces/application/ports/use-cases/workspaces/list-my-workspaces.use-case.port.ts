import type { IPageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { IMyWorkspace } from "../../repositories/membership.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IListMyWorkspacesInput {
  userId: UserId;
  page?: number;
  limit?: number;
}

export interface IListMyWorkspacesResult extends IPageInfo {
  items: IMyWorkspace[];
}

export interface IListMyWorkspaces {
  execute(input: IListMyWorkspacesInput): Promise<IListMyWorkspacesResult>;
}

export const LIST_MY_WORKSPACES = Symbol("ListMyWorkspaces");
