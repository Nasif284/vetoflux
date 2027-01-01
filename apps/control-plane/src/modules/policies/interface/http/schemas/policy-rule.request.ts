import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsInt, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";
import { RULE_ACTION_VALUES, type RuleAction } from "../../../domain/enums/rule-action.enum.ts";
import { RULE_TEMPLATE_ID_PATTERN } from "../ids/rule-template-id.ts";

const MAX_PRIORITY = 10_000;

export class PolicyRuleRequest {
  @ApiProperty({
    type: String,
    pattern: "^[a-z0-9-]{2,60}$",
    description: "Unique in the policy.",
  })
  @IsString()
  @MaxLength(60)
  ruleKey!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 100 })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ type: String, minLength: 1, maxLength: 1000 })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({
    type: "integer",
    minimum: 0,
    maximum: MAX_PRIORITY,
    description: "The lowest number comes first.",
  })
  @IsInt()
  @Min(0)
  @Max(MAX_PRIORITY)
  priority!: number;

  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: 4096,
    description: "CEL expression, at most 4096 bytes in UTF-8. Validating the draft checks it.",
  })
  @IsString()
  @MaxLength(4096)
  expression!: string;

  @ApiProperty({ type: String, enum: RULE_ACTION_VALUES })
  @IsIn(RULE_ACTION_VALUES)
  action!: RuleAction;

  @ApiPropertyOptional({
    type: String,
    pattern: "^[a-z0-9-]{2,40}$",
    description: "Required for require_approval, refused for every other action.",
  })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(40)
  approvalRoute?: string;

  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 500,
    description: "Shown to the agent when this rule decides.",
  })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(1000)
  agentMessage?: string;

  @ApiPropertyOptional({
    type: String,
    pattern: "^tpl_[0-9a-f-]{36}$",
    description: "The template this rule was made from.",
  })
  @IsOptionalNotNull()
  @IsString()
  @Matches(RULE_TEMPLATE_ID_PATTERN)
  templateId?: string;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  isEnabled!: boolean;
}
