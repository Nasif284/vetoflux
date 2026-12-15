import type { PageInfo } from "../../../../domain/value-objects/pagination.value-object.ts";
import type { MyWorkspace } from "../../repositories/membership.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface ListMyWorkspacesInput {
  userId: UserId;
  /** Counts from 1; 1 when not given. */
  page?: number;
  /** 1–100; 50 when not given. */
  limit?: number;
}

export interface ListMyWorkspacesResult extends PageInfo {
  items: MyWorkspace[];
}

export interface ListMyWorkspaces {
  execute(input: ListMyWorkspacesInput): Promise<ListMyWorkspacesResult>;
}

export const LIST_MY_WORKSPACES = Symbol("ListMyWorkspaces");
