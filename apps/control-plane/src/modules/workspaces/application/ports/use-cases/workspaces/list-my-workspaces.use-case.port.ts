import type { MyWorkspace } from "../../repositories/membership.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface ListMyWorkspacesInput {
  userId: UserId;
  /** 1–100; 50 when not given (spec Q24). */
  limit?: number;
  /** The decoded cursor: the last workspace id of the previous page (a UUID, without `ws_`). */
  after?: string;
}

export interface ListMyWorkspacesResult {
  items: MyWorkspace[];
  /** The last listed workspace id when more may follow; null on the last page. */
  nextCursor: string | null;
}

export interface ListMyWorkspaces {
  execute(input: ListMyWorkspacesInput): Promise<ListMyWorkspacesResult>;
}

export const LIST_MY_WORKSPACES = Symbol("ListMyWorkspaces");
