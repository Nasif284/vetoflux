import { IsInt, IsString, MaxLength, Min } from "class-validator";

// Anything not listed here (user_id, workspace_id…) is refused. Role still checks the name.
export class ChangeMemberRoleRequest {
  @IsString()
  @MaxLength(16)
  role!: string;

  @IsInt()
  @Min(1)
  version!: number;
}
