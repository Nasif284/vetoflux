import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { INVITE_ROLES } from "../../../domain/value-objects/invite-role.value-object.ts";
// An invite as owners and admins see it (spec §3.7). Never the token, its hash or the link: those
// reach only the invited mailbox.
export interface InviteResponse {
  // `inv_` + the invite's dashed lowercase UUID.
  id: string;
  email: string;
  role: string;
  // ISO 8601 UTC.
  expires_at: string;
  // True once `expires_at` has passed, so the dashboard can offer to invite again.
  expired: boolean;
  // ISO 8601 UTC.
  created_at: string;
  // `usr_` + 32 lowercase hex digits: who sent the invite.
  created_by: string;
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "InviteResponse" })
export class InviteResponseDoc implements InviteResponse {
  @ApiProperty({ type: String, pattern: "^inv_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String, enum: INVITE_ROLES })
  role!: string;

  @ApiProperty({ type: String, format: "date-time" })
  expires_at!: string;

  @ApiProperty({ type: Boolean })
  expired!: boolean;

  @ApiProperty({ type: String, format: "date-time" })
  created_at!: string;

  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  created_by!: string;
}
