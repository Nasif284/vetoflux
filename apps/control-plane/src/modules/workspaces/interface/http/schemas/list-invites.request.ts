import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import { PageRequest } from "./page.request.ts";

// `?status=open&limit=50&cursor=…`; only open invites can be listed, so status defaults to it.
export class ListInvitesRequest extends PageRequest {
  @ApiPropertyOptional({ type: String, enum: ["open"] })
  @IsOptional()
  @IsIn(["open"])
  status?: "open";
}
