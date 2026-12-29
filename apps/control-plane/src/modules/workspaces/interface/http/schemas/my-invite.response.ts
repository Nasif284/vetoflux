import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { INVITE_ROLE_VALUES } from "../../../domain/enums/invite-role.enum.ts";

export interface IMyInviteResponse {
  id: string;
  workspaceName: string;
  inviterDisplayName: string | null;
  role: string;
  expiresAt: string;
}

@ApiSchema({ name: "MyInviteResponse" })
export class MyInviteResponseDoc implements IMyInviteResponse {
  @ApiProperty({ type: String, pattern: "^inv_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String })
  workspaceName!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Null when the inviter's account is gone.",
  })
  inviterDisplayName!: string | null;

  @ApiProperty({ type: String, enum: INVITE_ROLE_VALUES })
  role!: string;

  @ApiProperty({ type: String, format: "date-time" })
  expiresAt!: string;
}
