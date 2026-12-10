import { ApiProperty } from "@nestjs/swagger";
import { INVITE_ROLES } from "../../../domain/value-objects/invite-role.value-object.ts";
import { IsString, MaxLength } from "class-validator";

// The length caps stop oversized input at the edge; EmailAddress and InviteRole still check the
// content, and InviteRole refuses "owner". Anything not listed here is refused.
export class CreateInviteRequest {
  @ApiProperty({ type: String, format: "email", maxLength: 254 })
  @IsString()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ type: String, enum: INVITE_ROLES })
  @IsString()
  @MaxLength(16)
  role!: string;
}
