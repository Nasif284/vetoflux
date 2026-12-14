import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";

export class AcceptInviteRequest {
  // A token is 43 base64url characters; empty or unknown ones fail in the use case.
  @ApiProperty({
    type: String,
    maxLength: 43,
    description: "From the `#token=` fragment of the invite link.",
  })
  @IsString()
  @MaxLength(43)
  token!: string;
}
