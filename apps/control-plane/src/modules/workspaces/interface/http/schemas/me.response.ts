import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { ROLES } from "../../../domain/value-objects/role.value-object.ts";
// `GET /me`: the signed-in user and every active workspace they belong to (spec §3.7).
export interface MeResponse {
  user: {
    // `usr_` + 32 lowercase hex digits.
    id: string;
    email: string;
    display_name: string;
  };
  workspaces: {
    // `ws_` + the dashed lowercase UUID.
    id: string;
    slug: string;
    name: string;
    role: string;
  }[];
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "MeUser" })
export class MeUserDoc {
  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  id!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String })
  display_name!: string;
}

@ApiSchema({ name: "MeWorkspace" })
export class MeWorkspaceDoc {
  @ApiProperty({ type: String, pattern: "^ws_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String, enum: ROLES })
  role!: string;
}

@ApiSchema({ name: "MeResponse" })
export class MeResponseDoc implements MeResponse {
  @ApiProperty({ type: MeUserDoc })
  user!: MeUserDoc;

  @ApiProperty({ type: [MeWorkspaceDoc] })
  workspaces!: MeWorkspaceDoc[];
}
