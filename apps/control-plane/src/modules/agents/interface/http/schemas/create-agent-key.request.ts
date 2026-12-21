import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsRFC3339 } from "class-validator";
import {
  AGENT_KEY_MODE_VALUES,
  AgentKeyModes,
  type AgentKeyMode,
} from "../../../domain/enums/agent-key-mode.enum.ts";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

export class CreateAgentKeyRequest {
  @ApiPropertyOptional({ type: String, enum: AGENT_KEY_MODE_VALUES, default: AgentKeyModes.LIVE })
  @IsOptionalNotNull()
  @IsIn(AGENT_KEY_MODE_VALUES)
  mode?: AgentKeyMode;

  @ApiPropertyOptional({
    type: String,
    format: "date-time",
    description: "In the future and at most 365 days ahead; without it the key never expires.",
  })
  @IsOptionalNotNull()
  @IsRFC3339()
  expiresAt?: string;
}
