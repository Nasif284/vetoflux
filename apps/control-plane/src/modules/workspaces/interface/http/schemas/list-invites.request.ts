import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import { PageRequest } from "./page.request.ts";

// `?status=open&limit=50&cursor=…`. Only open invites can be listed, so a missing status means
// "open" and any other value is refused.
export class ListInvitesRequest extends PageRequest {
  @ApiPropertyOptional({ type: String, enum: ["open"] })
  @IsOptional()
  @IsIn(["open"])
  status?: "open";
}
