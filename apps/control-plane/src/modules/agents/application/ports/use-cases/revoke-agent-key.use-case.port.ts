import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { KeyRevokeReason } from "../../../domain/enums/key-revoke-reason.enum.ts";
import type { IAgentKeySummary } from "./create-agent-key.use-case.port.ts";

export interface IRevokeAgentKeyInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  keyId: string;
  reason?: KeyRevokeReason;
}

export type RevokeAgentKeyResult = IAgentKeySummary;

export interface IRevokeAgentKey {
  execute(input: IRevokeAgentKeyInput): Promise<RevokeAgentKeyResult>;
}

export const REVOKE_AGENT_KEY = Symbol("RevokeAgentKey");
