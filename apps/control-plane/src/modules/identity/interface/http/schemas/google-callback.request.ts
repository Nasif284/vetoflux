import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString } from "class-validator";

// All optional so a bad callback still redirects; Google adds the rest; only code and state read.
export class GoogleCallbackRequest {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  scope?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  authuser?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  prompt?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  hd?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  iss?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  error?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  error_description?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  error_uri?: string;
}
