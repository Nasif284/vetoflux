import { IsOptional, IsString } from "class-validator";

// Only the type is checked here; ReturnPath refuses anything that is not a dashboard path.
export class StartGoogleSignInRequest {
  @IsOptional()
  @IsString()
  return_to?: string;
}
