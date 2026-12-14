import { ApiProperty } from "@nestjs/swagger";
import { INVITE_ROLES } from "../../../domain/value-objects/invite-role.value-object.ts";
import { IsString, MaxLength } from "class-validator";

// Length caps at the edge; value objects check content and InviteRole refuses "owner".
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
