import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, MaxLength } from "class-validator";

// The length caps stop oversized input at the edge; WorkspaceSlug, WorkspaceName and TimeZone
// still check the content. Anything not listed here (status, created_by…) is refused.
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
