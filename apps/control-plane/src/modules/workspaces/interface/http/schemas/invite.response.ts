import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { INVITE_ROLE_VALUES } from "../../../domain/enums/invite-role.enum.ts";
export interface IInviteResponse {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  expired: boolean;
  createdAt: string;
  createdBy: string;
}

@ApiSchema({ name: "InviteResponse" })
export class InviteResponseDoc implements IInviteResponse {
  @ApiProperty({ type: String, pattern: "^inv_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String, enum: INVITE_ROLE_VALUES })
  role!: string;

  @ApiProperty({ type: String, format: "date-time" })
  expiresAt!: string;

  @ApiProperty({ type: Boolean })
  expired!: boolean;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  createdBy!: string;
}
