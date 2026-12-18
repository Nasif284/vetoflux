import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";

export class PreviewInviteRequest {
  @ApiProperty({
    type: String,
    maxLength: 43,
    description: "From the `#token=` fragment of the invite link.",
  })
  @IsString()
  @MaxLength(43)
  token!: string;
}
