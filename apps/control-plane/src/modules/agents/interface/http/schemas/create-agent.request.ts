import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsString, MaxLength } from "class-validator";
import {
  AGENT_ENVIRONMENT_VALUES,
  type AgentEnvironment,
} from "../../../domain/enums/agent-environment.enum.ts";
import { AgentLimitsRequest } from "./agent-limits.request.ts";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

export class CreateAgentRequest extends AgentLimitsRequest {
  @ApiProperty({
    type: String,
    pattern: "^[a-z0-9-]{2,50}$",
    description: "Cannot be changed later.",
  })
  @IsString()
  @MaxLength(50)
  name!: string;

  @ApiPropertyOptional({ type: String, maxLength: 500 })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiProperty({ type: String, enum: AGENT_ENVIRONMENT_VALUES })
  @IsIn(AGENT_ENVIRONMENT_VALUES)
  environment!: AgentEnvironment;
}
