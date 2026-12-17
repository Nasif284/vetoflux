import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, MaxLength } from "class-validator";

export class CreateWorkspaceRequest {
  @ApiProperty({ type: String, pattern: "^[a-z0-9-]{3,40}$" })
  @IsString()
  @MaxLength(40)
  slug!: string;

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
  timeZone?: string;
}
