import { ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsInt, IsObject, Min, ValidateNested } from "class-validator";
import { PolicyRuleRequest } from "./policy-rule.request.ts";

const MAX_RULES = 500;

export class UpdateDraftRequest {
  @ApiProperty({ type: "integer", minimum: 1, description: "The version last read." })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({
    type: [PolicyRuleRequest],
    maxItems: MAX_RULES,
    description: "Replaces every rule of the draft.",
  })
  @IsArray()
  @ArrayMaxSize(MAX_RULES)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => PolicyRuleRequest)
  rules!: PolicyRuleRequest[];
}
