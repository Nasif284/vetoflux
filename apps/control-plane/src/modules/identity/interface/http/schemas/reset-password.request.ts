import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";
import {
  PLAIN_PASSWORD_MAX_LENGTH,
  PLAIN_PASSWORD_MIN_LENGTH,
} from "../../../domain/value-objects/plain-password.value-object.ts";

export class ResetPasswordRequest {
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
}
