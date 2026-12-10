import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString } from "class-validator";

// Only the type is checked here; ReturnPath refuses anything that is not a dashboard path.
export class StartGoogleSignInRequest {
  @ApiPropertyOptional({
    type: String,
    description: "Dashboard path to land on after sign-in; default `/`.",
  })
  @IsOptional()
  @IsString()
  return_to?: string;
}
