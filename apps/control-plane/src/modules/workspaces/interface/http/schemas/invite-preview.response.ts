import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { INVITE_ROLE_VALUES } from "../../../domain/enums/invite-role.enum.ts";

export interface IInvitePreviewResponse {
  workspaceName: string;
  inviterDisplayName: string | null;
  email: string;
  role: string;
  expiresAt: string;
  accountExists: boolean;
}

@ApiSchema({ name: "InvitePreviewResponse" })
export class InvitePreviewResponseDoc implements IInvitePreviewResponse {
  @ApiProperty({ type: String })
  workspaceName!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Null when the inviter's account is gone.",
  })
  inviterDisplayName!: string | null;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String, enum: INVITE_ROLE_VALUES })
  role!: string;

  @ApiProperty({ type: String, format: "date-time" })
  expiresAt!: string;

  @ApiProperty({
    type: Boolean,
    description: "True when the invite's email already has an account: sign in, then accept.",
  })
  accountExists!: boolean;
}
