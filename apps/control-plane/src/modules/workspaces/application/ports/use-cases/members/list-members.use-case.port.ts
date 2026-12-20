import type { PageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { MemberProfile } from "../../repositories/member-profile.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface ListMembersInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  page?: number;
  limit?: number;
}

export interface ListMembersResult extends PageInfo {
  items: MemberProfile[];
}

export interface ListMembers {
  execute(input: ListMembersInput): Promise<ListMembersResult>;
}

export const LIST_MEMBERS = Symbol("ListMembers");
