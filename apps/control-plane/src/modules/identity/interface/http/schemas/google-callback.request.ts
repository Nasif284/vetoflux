import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString } from "class-validator";

// Everything is optional so that a missing code or state still reaches the controller, which
// answers with a redirect to the login page instead of a JSON error in the browser tab. The
// fields after `state` are what Google adds to a real callback; the pipe refuses undeclared
// fields, so without them every real sign-in would fail. Only `code` and `state` are read.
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
