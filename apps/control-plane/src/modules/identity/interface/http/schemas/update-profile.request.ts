import { ApiProperty } from "@nestjs/swagger";
import { IsInt, IsString, MaxLength, Min } from "class-validator";
import { DISPLAY_NAME_MAX_LENGTH } from "../../../domain/value-objects/display-name.value-object.ts";

export class UpdateProfileRequest {
  @ApiProperty({ type: String, minLength: 1, maxLength: DISPLAY_NAME_MAX_LENGTH })
  @IsString()
  @MaxLength(100)
  displayName!: string;

  @ApiProperty({
    type: "integer",
    minimum: 1,
    description: "The user's version from GET /me; a stale one answers 409.",
  })
  @IsInt()
  @Min(1)
  version!: number;
}
