import { ApiProperty } from "@nestjs/swagger";
import { IsInt, IsString, MaxLength, Min } from "class-validator";

export class PublishDraftRequest {
  @ApiProperty({ type: "integer", minimum: 1, description: "The version that was reviewed." })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: 1000,
    description: "Why the policy changes. Every member can read it.",
  })
  @IsString()
  @MaxLength(2000)
  changeNote!: string;
}
