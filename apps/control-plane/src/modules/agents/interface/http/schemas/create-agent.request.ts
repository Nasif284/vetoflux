import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import {
  AGENT_ENVIRONMENT_VALUES,
  type AgentEnvironment,
} from "../../../domain/enums/agent-environment.enum.ts";
import { AgentLimitsRequest } from "./agent-limits.request.ts";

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
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiProperty({ type: String, enum: AGENT_ENVIRONMENT_VALUES })
  @IsIn(AGENT_ENVIRONMENT_VALUES)
  environment!: AgentEnvironment;
}
