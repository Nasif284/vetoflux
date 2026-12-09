import { IsOptional, IsString } from "class-validator";

// Everything is optional so that a missing code or state still reaches the controller, which
// answers with a redirect to the login page instead of a JSON error in the browser tab. The
// fields after `state` are what Google adds to a real callback; the pipe refuses undeclared
// fields, so without them every real sign-in would fail. Only `code` and `state` are read.
export class GoogleCallbackRequest {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  scope?: string;

  @IsOptional()
  @IsString()
  authuser?: string;

  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsString()
  hd?: string;

  @IsOptional()
  @IsString()
  iss?: string;

  @IsOptional()
  @IsString()
  error?: string;

  @IsOptional()
  @IsString()
  error_description?: string;

  @IsOptional()
  @IsString()
  error_uri?: string;
}
