import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { PageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { MyInvite } from "../../repositories/my-invite.repository.port.ts";

export interface ListMyInvitesInput {
  userId: UserId;
  page?: number;
  limit?: number;
}

/** Items carry cleaned names (`PlainTextName`), safe to show outside the workspace. */
export interface ListMyInvitesResult extends PageInfo {
  items: MyInvite[];
}

export interface ListMyInvites {
  execute(input: ListMyInvitesInput): Promise<ListMyInvitesResult>;
}

export const LIST_MY_INVITES = Symbol("ListMyInvites");
