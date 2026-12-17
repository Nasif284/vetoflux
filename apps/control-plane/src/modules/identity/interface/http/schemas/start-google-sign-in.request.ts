import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString } from "class-validator";

export class StartGoogleSignInRequest {
  @ApiPropertyOptional({
    type: String,
    description: "Dashboard path to land on after sign-in; default `/`.",
  })
  @IsOptional()
  @IsString()
  returnTo?: string;
}
