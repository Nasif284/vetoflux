import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { ROLE_VALUES } from "../../../domain/enums/role.enum.ts";
export interface IMeResponse {
  user: {
    id: string;
    email: string;
    displayName: string;
    version: number;
  };
  workspaces: {
    id: string;
    slug: string;
    name: string;
    role: string;
  }[];
}

@ApiSchema({ name: "MeUser" })
export class MeUserDoc {
  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  id!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String })
  displayName!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;
}

@ApiSchema({ name: "MeWorkspace" })
export class MeWorkspaceDoc {
  @ApiProperty({ type: String, pattern: "^ws_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String, enum: ROLE_VALUES })
  role!: string;
}

@ApiSchema({ name: "MeResponse" })
export class MeResponseDoc implements IMeResponse {
  @ApiProperty({ type: MeUserDoc })
  user!: MeUserDoc;

  @ApiProperty({ type: [MeWorkspaceDoc] })
  workspaces!: MeWorkspaceDoc[];
}
