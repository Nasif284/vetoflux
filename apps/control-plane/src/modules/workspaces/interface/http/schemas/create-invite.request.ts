import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";
import { INVITE_ROLE_VALUES } from "../../../domain/enums/invite-role.enum.ts";

// Length caps at the edge; value objects check content and InviteRole refuses "owner".
export class CreateInviteRequest {
  @ApiProperty({ type: String, format: "email", maxLength: 254 })
  @IsString()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ type: String, enum: INVITE_ROLE_VALUES })
  @IsString()
  @MaxLength(16)
  role!: string;
}
