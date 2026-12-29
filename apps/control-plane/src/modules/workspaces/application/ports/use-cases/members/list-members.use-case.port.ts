import type { IPageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { IMemberProfile } from "../../repositories/member-profile.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IListMembersInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  page?: number;
  limit?: number;
}

export interface IListMembersResult extends IPageInfo {
  items: IMemberProfile[];
}

export interface IListMembers {
  execute(input: IListMembersInput): Promise<IListMembersResult>;
}

export const LIST_MEMBERS = Symbol("ListMembers");
