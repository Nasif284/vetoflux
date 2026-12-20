import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  INVITE_LIST_FILTER_VALUES,
  type InviteListFilter,
} from "../../../domain/enums/invite-list-filter.enum.ts";

export class ListInvitesRequest extends PageRequest {
  @ApiPropertyOptional({ type: String, enum: INVITE_LIST_FILTER_VALUES })
  @IsOptional()
  @IsIn(INVITE_LIST_FILTER_VALUES)
  status?: InviteListFilter;
}
