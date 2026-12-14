import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, MaxLength } from "class-validator";

// Length caps at the edge; value objects check content; undeclared fields are refused.
export class CreateWorkspaceRequest {
  @ApiProperty({ type: String, pattern: "^[a-z0-9-]{3,40}$" })
  @IsString()
  @MaxLength(40)
  slug!: string;

  // 100 code points can be up to 400 UTF-16 units; WorkspaceName counts code points.
  @ApiProperty({ type: String, minLength: 1, maxLength: 100, description: "Trimmed first." })
  @IsString()
  @MaxLength(400)
  name!: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: 64,
    description: "IANA zone name; default `UTC`.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  time_zone?: string;
}
