import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsInt, IsString, MaxLength, Min } from "class-validator";
import {
  AGENT_ENVIRONMENT_VALUES,
  type AgentEnvironment,
} from "../../../domain/enums/agent-environment.enum.ts";
import { AGENT_STATUS_VALUES, type AgentStatus } from "../../../domain/enums/agent-status.enum.ts";
import { AgentLimitsRequest } from "./agent-limits.request.ts";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

/** No `name`: names appear in policy rules, so they never change (spec Q10). */
export class UpdateAgentRequest extends AgentLimitsRequest {
  @ApiProperty({ type: "integer", minimum: 1, description: "The agent's `version` as last read." })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({ type: String, maxLength: 500 })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ type: String, enum: AGENT_ENVIRONMENT_VALUES })
  @IsOptionalNotNull()
  @IsIn(AGENT_ENVIRONMENT_VALUES)
  environment?: AgentEnvironment;

  @ApiPropertyOptional({ type: String, enum: AGENT_STATUS_VALUES })
  @IsOptionalNotNull()
  @IsIn(AGENT_STATUS_VALUES)
  status?: AgentStatus;
}
