import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";

export class ForgotPasswordRequest {
  @ApiProperty({ type: String, format: "email", maxLength: 254 })
  @IsString()
  @MaxLength(254)
  email!: string;
}
