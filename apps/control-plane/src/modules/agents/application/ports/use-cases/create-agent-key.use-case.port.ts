import type { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentKeyMode } from "../../../domain/enums/agent-key-mode.enum.ts";
import type { AgentKeyState } from "../../../domain/enums/agent-key-state.enum.ts";
import type { KeyRevokeReason } from "../../../domain/enums/key-revoke-reason.enum.ts";

export interface CreateAgentKeyInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  agentId: string;
  mode?: AgentKeyMode;
  expiresAt?: Date;
}

export interface AgentKeySummary {
  id: string;
  agentId: string;
  mode: AgentKeyMode;
  keyPrefix: string;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  revokeReason: KeyRevokeReason | null;
  createdAt: Date;
  state: AgentKeyState;
}

/** `secret` is the full key: returned this once and never stored. */
export interface CreateAgentKeyResult extends AgentKeySummary {
  secret: SecretText;
}

export interface CreateAgentKey {
  execute(input: CreateAgentKeyInput): Promise<CreateAgentKeyResult>;
}

export const CREATE_AGENT_KEY = Symbol("CreateAgentKey");
