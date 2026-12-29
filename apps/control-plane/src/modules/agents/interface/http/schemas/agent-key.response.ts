import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { AGENT_KEY_MODE_VALUES } from "../../../domain/enums/agent-key-mode.enum.ts";
import { AGENT_KEY_STATE_VALUES } from "../../../domain/enums/agent-key-state.enum.ts";
import { KEY_REVOKE_REASON_VALUES } from "../../../domain/enums/key-revoke-reason.enum.ts";

export interface IAgentKeyResponse {
  id: string;
  agentId: string;
  mode: string;
  keyPrefix: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  createdAt: string;
  state: string;
}

// Security: no field carries the key or its hash; the prefix is the only part ever shown again.
@ApiSchema({ name: "AgentKeyResponse" })
export class AgentKeyResponseDoc implements IAgentKeyResponse {
  @ApiProperty({ type: String, pattern: "^key_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, pattern: "^agt_[0-9a-f-]{36}$" })
  agentId!: string;

  @ApiProperty({ type: String, enum: AGENT_KEY_MODE_VALUES })
  mode!: string;

  @ApiProperty({
    type: String,
    pattern: "^vf_(live|test)_.{4}$",
    description: "First 12 characters.",
  })
  keyPrefix!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  expiresAt!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  lastUsedAt!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  revokedAt!: string | null;

  @ApiProperty({ type: String, enum: KEY_REVOKE_REASON_VALUES, nullable: true })
  revokeReason!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, enum: AGENT_KEY_STATE_VALUES })
  state!: string;
}
