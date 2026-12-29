import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IPageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { IMyInvite } from "../../repositories/my-invite.repository.port.ts";

export interface IListMyInvitesInput {
  userId: UserId;
  page?: number;
  limit?: number;
}

export interface IListMyInvitesResult extends IPageInfo {
  items: IMyInvite[];
}

export interface IListMyInvites {
  execute(input: IListMyInvitesInput): Promise<IListMyInvitesResult>;
}

export const LIST_MY_INVITES = Symbol("ListMyInvites");
