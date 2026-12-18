import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";

export class InviteSignUpRequest {
  @ApiProperty({
    type: String,
    maxLength: 43,
    description: "From the `#token=` fragment of the invite link.",
  })
  @IsString()
  @MaxLength(43)
  token!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 100 })
  @IsString()
  @MaxLength(100)
  displayName!: string;

  @ApiProperty({ type: String, format: "password", minLength: 12, maxLength: 128 })
  @IsString()
  @MaxLength(128)
  password!: string;
}
