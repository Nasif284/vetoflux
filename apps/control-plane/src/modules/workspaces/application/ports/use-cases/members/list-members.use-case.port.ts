import type { MemberProfile } from "../../repositories/member-profile.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../domain/value-objects/workspace-id.value-object.ts";

export interface ListMembersInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `read` action. */
  userId: UserId;
  /** 1–100; 50 when not given (spec Q24). */
  limit?: number;
  /** The decoded cursor: the last membership id of the previous page (a UUID, without `mem_`). */
  after?: string;
}

export interface ListMembersResult {
  items: MemberProfile[];
  /** The last listed membership id when more may follow; null on the last page. */
  nextCursor: string | null;
}

export interface ListMembers {
  execute(input: ListMembersInput): Promise<ListMembersResult>;
}

export const LIST_MEMBERS = Symbol("ListMembers");
