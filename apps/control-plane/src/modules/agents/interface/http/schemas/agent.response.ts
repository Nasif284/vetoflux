import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { AGENT_ENVIRONMENT_VALUES } from "../../../domain/enums/agent-environment.enum.ts";
import { AGENT_STATUS_VALUES } from "../../../domain/enums/agent-status.enum.ts";

export interface IAgentResponse {
  id: string;
  name: string;
  description: string;
  environment: string;
  status: string;
  dailyBudgetMicros: number | null;
  sessionBudgetMicros: number | null;
  maxIdenticalCalls: number;
  loopWindowSeconds: number;
  maxCallsPerMinute: number;
  maxCallsPerDay: number | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

@ApiSchema({ name: "AgentResponse" })
export class AgentResponseDoc implements IAgentResponse {
  @ApiProperty({ type: String, pattern: "^agt_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, pattern: "^[a-z0-9-]{2,50}$" })
  name!: string;

  @ApiProperty({ type: String, description: "Empty when none was given." })
  description!: string;

  @ApiProperty({ type: String, enum: AGENT_ENVIRONMENT_VALUES })
  environment!: string;

  @ApiProperty({
    type: String,
    enum: AGENT_STATUS_VALUES,
    description: "An archived agent keeps its last status and has `archivedAt` set.",
  })
  status!: string;

  @ApiProperty({ type: "integer", minimum: 0, nullable: true, description: "Null: no cap." })
  dailyBudgetMicros!: number | null;

  @ApiProperty({ type: "integer", minimum: 0, nullable: true, description: "Null: no cap." })
  sessionBudgetMicros!: number | null;

  @ApiProperty({ type: "integer", minimum: 2, maximum: 20 })
  maxIdenticalCalls!: number;

  @ApiProperty({ type: "integer", minimum: 10, maximum: 3600 })
  loopWindowSeconds!: number;

  @ApiProperty({ type: "integer", minimum: 1, maximum: 100000 })
  maxCallsPerMinute!: number;

  @ApiProperty({ type: "integer", minimum: 1, nullable: true, description: "Null: no cap." })
  maxCallsPerDay!: number | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  archivedAt!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;
}
