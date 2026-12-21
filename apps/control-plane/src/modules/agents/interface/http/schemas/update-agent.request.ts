import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";
import {
  AGENT_ENVIRONMENT_VALUES,
  type AgentEnvironment,
} from "../../../domain/enums/agent-environment.enum.ts";
import { AGENT_STATUS_VALUES, type AgentStatus } from "../../../domain/enums/agent-status.enum.ts";
import { AgentLimitsRequest } from "./agent-limits.request.ts";

/** No `name`: names appear in policy rules, so they never change (spec Q10). */
export class UpdateAgentRequest extends AgentLimitsRequest {
  @ApiProperty({ type: "integer", minimum: 1, description: "The agent's `version` as last read." })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({ type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ type: String, enum: AGENT_ENVIRONMENT_VALUES })
  @IsOptional()
  @IsIn(AGENT_ENVIRONMENT_VALUES)
  environment?: AgentEnvironment;

  @ApiPropertyOptional({ type: String, enum: AGENT_STATUS_VALUES })
  @IsOptional()
  @IsIn(AGENT_STATUS_VALUES)
  status?: AgentStatus;
}
