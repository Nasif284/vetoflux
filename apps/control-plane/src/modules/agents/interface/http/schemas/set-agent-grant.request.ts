import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import { TOOL_SCOPE_VALUES, type ToolScope } from "../../../domain/enums/tool-scope.enum.ts";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

const MAX_NAMES = 200;
const MAX_NAME_LENGTH = 128;

export class SetAgentGrantRequest {
  @ApiProperty({ type: String, enum: TOOL_SCOPE_VALUES })
  @IsIn(TOOL_SCOPE_VALUES)
  toolScope!: ToolScope;

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_NAMES,
    description: "Required, non-empty, for scope listed; MCP upstreams only.",
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(MAX_NAMES)
  @IsString({ each: true })
  @MaxLength(MAX_NAME_LENGTH, { each: true })
  allowedToolNames?: string[];

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_NAMES,
    description: "Must be empty until model prices exist.",
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(MAX_NAMES)
  @IsString({ each: true })
  @MaxLength(MAX_NAME_LENGTH, { each: true })
  allowedModels?: string[];

  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 200000,
    nullable: true,
    description: "LLM upstreams only; null means no cap.",
  })
  @IsOptional()
  @IsInt()
  maxOutputTokens?: number | null;
}
