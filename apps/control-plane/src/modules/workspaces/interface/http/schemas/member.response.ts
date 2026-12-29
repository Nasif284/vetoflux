import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { ROLE_VALUES } from "../../../domain/enums/role.enum.ts";
export interface IMemberInviterResponse {
  userId: string;
  displayName: string | null;
}

export interface IMemberResponse {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: string;
  version: number;
  joinedAt: string;
  invitedBy: IMemberInviterResponse | null;
}

@ApiSchema({ name: "MemberInviterResponse" })
export class MemberInviterResponseDoc implements IMemberInviterResponse {
  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  userId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Null once the inviter is no longer a member of this workspace.",
  })
  displayName!: string | null;
}

@ApiSchema({ name: "MemberResponse" })
export class MemberResponseDoc implements IMemberResponse {
  @ApiProperty({ type: String, pattern: "^mem_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  userId!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String })
  displayName!: string;

  @ApiProperty({ type: String, enum: ROLE_VALUES })
  role!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;

  @ApiProperty({ type: String, format: "date-time" })
  joinedAt!: string;

  @ApiProperty({
    type: MemberInviterResponseDoc,
    nullable: true,
    description: "Null for the member who created the workspace.",
  })
  invitedBy!: MemberInviterResponseDoc | null;
}
