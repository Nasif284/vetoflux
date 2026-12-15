import type { PageInfo } from "../../../../domain/value-objects/pagination.value-object.ts";
import type { MemberProfile } from "../../repositories/member-profile.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../domain/value-objects/workspace-id.value-object.ts";

export interface ListMembersInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `read` action. */
  userId: UserId;
  /** Counts from 1; 1 when not given. */
  page?: number;
  /** 1–100; 50 when not given. */
  limit?: number;
}

export interface ListMembersResult extends PageInfo {
  items: MemberProfile[];
}

export interface ListMembers {
  execute(input: ListMembersInput): Promise<ListMembersResult>;
}

export const LIST_MEMBERS = Symbol("ListMembers");
