import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";

// The length cap stops oversized input at the edge; EmailAddress still checks the format.
export class StartSignUpRequest {
  @ApiProperty({ type: String, format: "email", maxLength: 254 })
  @IsString()
  @MaxLength(254)
  email!: string;
}
