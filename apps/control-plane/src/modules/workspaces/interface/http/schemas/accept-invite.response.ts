import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { ROLE_VALUES } from "../../../domain/enums/role.enum.ts";
export interface IAcceptInviteResponse {
  workspaceId: string;
  role: string;
}

@ApiSchema({ name: "AcceptInviteResponse" })
export class AcceptInviteResponseDoc implements IAcceptInviteResponse {
  @ApiProperty({ type: String, pattern: "^ws_[0-9a-f-]{36}$" })
  workspaceId!: string;

  @ApiProperty({ type: String, enum: ROLE_VALUES })
  role!: string;
}
