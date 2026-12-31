import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsInt, Max, Min } from "class-validator";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

const MAX_VERSION_NO = 2_147_483_647;

export class CreateDraftRequest {
  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: MAX_VERSION_NO,
    description: "Published version to copy. Without it, the active one, or no rules.",
  })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  @Max(MAX_VERSION_NO)
  fromVersionNo?: number;
}
