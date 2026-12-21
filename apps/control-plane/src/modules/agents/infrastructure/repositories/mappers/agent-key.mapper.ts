import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentKey } from "../../../domain/entities/agent-key.entity.ts";
import { AGENT_KEY_MODE_VALUES } from "../../../domain/enums/agent-key-mode.enum.ts";
import { KEY_REVOKE_REASON_VALUES } from "../../../domain/enums/key-revoke-reason.enum.ts";
import { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import { AgentKeyId } from "../../../domain/value-objects/agent-key-id.value-object.ts";
import { AgentKeyPrefix } from "../../../domain/value-objects/agent-key-prefix.value-object.ts";
import { oneOf } from "./stored-value.ts";

// Security: every column but key_hash; s4_app cannot SELECT it, and no read path needs it.
export const AGENT_KEY_SELECT = {
  id: true,
  workspaceId: true,
  agentId: true,
  mode: true,
  keyPrefix: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  revokedBy: true,
  revokeReason: true,
  createdBy: true,
  createdAt: true,
} as const;

export interface AgentKeyRow {
  id: string;
  workspaceId: string;
  agentId: string;
  mode: string;
  keyPrefix: string;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  revokedBy: string | null;
  revokeReason: string | null;
  createdBy: string | null;
  createdAt: Date;
}

export const AgentKeyMapper = {
  toDomain(row: AgentKeyRow): AgentKey {
    try {
      if (row.createdBy === null) {
        throw new Error("Agent key has no creator.");
      }
      return AgentKey.restore({
        id: AgentKeyId.create(row.id),
        workspaceId: WorkspaceId.create(row.workspaceId),
        agentId: AgentId.create(row.agentId),
        mode: oneOf(AGENT_KEY_MODE_VALUES, row.mode, "mode"),
        prefix: AgentKeyPrefix.create(row.keyPrefix),
        expiresAt: row.expiresAt,
        lastUsedAt: row.lastUsedAt,
        revokedAt: row.revokedAt,
        revokedBy: row.revokedBy === null ? null : UserId.create(row.revokedBy),
        revokeReason:
          row.revokeReason === null
            ? null
            : oneOf(KEY_REVOKE_REASON_VALUES, row.revokeReason, "revoke_reason"),
        createdBy: UserId.create(row.createdBy),
        createdAt: row.createdAt,
      });
    } catch (error) {
      throw new Error("A stored agent key row is not valid.", { cause: error });
    }
  },
};
