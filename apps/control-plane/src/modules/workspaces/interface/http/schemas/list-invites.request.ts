import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import { PageRequest } from "./page.request.ts";
import {
  INVITE_LIST_FILTER_VALUES,
  type InviteListFilter,
} from "../../../domain/enums/invite-list-filter.enum.ts";

// `?status=open&limit=50&cursor=…`; only open invites can be listed, so status defaults to it.
export class ListInvitesRequest extends PageRequest {
  @ApiPropertyOptional({ type: String, enum: INVITE_LIST_FILTER_VALUES })
  @IsOptional()
  @IsIn(INVITE_LIST_FILTER_VALUES)
  status?: InviteListFilter;
}
