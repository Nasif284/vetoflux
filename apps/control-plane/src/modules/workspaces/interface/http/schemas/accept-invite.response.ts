import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { ROLES } from "../../../domain/value-objects/role.value-object.ts";
// The workspace the caller joined (or already belonged to) and their role in it.
export interface AcceptInviteResponse {
  // `ws_` + the dashed lowercase UUID.
  workspace_id: string;
  role: string;
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "AcceptInviteResponse" })
export class AcceptInviteResponseDoc implements AcceptInviteResponse {
  @ApiProperty({ type: String, pattern: "^ws_[0-9a-f-]{36}$" })
  workspace_id!: string;

  @ApiProperty({ type: String, enum: ROLES })
  role!: string;
}
