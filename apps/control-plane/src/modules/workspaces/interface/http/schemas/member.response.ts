import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { ROLE_VALUES } from "../../../domain/enums/role.enum.ts";
// One member of a workspace (spec §3.7, Q13).
export interface MemberResponse {
  // `mem_` + the membership's dashed lowercase UUID; the `{memberId}` of PATCH and DELETE.
  id: string;
  // `usr_` + 32 lowercase hex digits.
  userId: string;
  email: string;
  displayName: string;
  role: string;
  // Send it back on PATCH; a stale one is 409 VF_VERSION_CONFLICT.
  version: number;
  // ISO 8601 UTC.
  joinedAt: string;
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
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
