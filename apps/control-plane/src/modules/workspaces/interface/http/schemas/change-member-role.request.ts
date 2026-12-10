import { ApiProperty } from "@nestjs/swagger";
import { ROLES } from "../../../domain/value-objects/role.value-object.ts";
import { IsInt, IsString, MaxLength, Min } from "class-validator";

// Anything not listed here (user_id, workspace_id…) is refused. Role still checks the name.
export class ChangeMemberRoleRequest {
  @ApiProperty({ type: String, enum: ROLES })
  @IsString()
  @MaxLength(16)
  role!: string;

  @ApiProperty({ type: "integer", minimum: 1, description: "The member's `version` as last read." })
  @IsInt()
  @Min(1)
  version!: number;
}
