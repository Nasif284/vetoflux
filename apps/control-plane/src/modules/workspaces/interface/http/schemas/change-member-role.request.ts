import { ApiProperty } from "@nestjs/swagger";
import { IsInt, IsString, MaxLength, Min } from "class-validator";
import { ROLE_VALUES } from "../../../domain/enums/role.enum.ts";

export class ChangeMemberRoleRequest {
  @ApiProperty({ type: String, enum: ROLE_VALUES })
  @IsString()
  @MaxLength(16)
  role!: string;

  @ApiProperty({ type: "integer", minimum: 1, description: "The member's `version` as last read." })
  @IsInt()
  @Min(1)
  version!: number;
}
