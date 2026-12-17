import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { ROLE_VALUES } from "../../../domain/enums/role.enum.ts";
export interface MemberResponse {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: string;
  version: number;
  joinedAt: string;
}

@ApiSchema({ name: "MemberResponse" })
export class MemberResponseDoc implements MemberResponse {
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
}
