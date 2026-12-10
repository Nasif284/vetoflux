import { ApiProperty } from "@nestjs/swagger";
import { DISPLAY_NAME_MAX_LENGTH } from "../../../domain/value-objects/display-name.value-object.ts";
import {
  PLAIN_PASSWORD_MAX_LENGTH,
  PLAIN_PASSWORD_MIN_LENGTH,
} from "../../../domain/value-objects/plain-password.value-object.ts";
import { IsString, MaxLength } from "class-validator";

// Length caps stop oversized input at the edge, before any hashing; PlainPassword and
// DisplayName still hold the real rules. The token is 32 random bytes in base64url: 43 characters.
export class CompleteSignUpRequest {
  @ApiProperty({
    type: String,
    maxLength: 43,
    description: "From the `#token=` fragment of the emailed link.",
  })
  @IsString()
  @MaxLength(43)
  token!: string;

  @ApiProperty({
    type: String,
    format: "password",
    minLength: PLAIN_PASSWORD_MIN_LENGTH,
    maxLength: PLAIN_PASSWORD_MAX_LENGTH,
  })
  @IsString()
  @MaxLength(128)
  password!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: DISPLAY_NAME_MAX_LENGTH })
  @IsString()
  @MaxLength(100)
  display_name!: string;
}
