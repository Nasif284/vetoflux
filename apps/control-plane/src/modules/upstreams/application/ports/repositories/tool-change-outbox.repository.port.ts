import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolChangeDetector } from "../../../domain/enums/tool-change-detector.enum.ts";
import type { ToolChangeType } from "../../../domain/enums/tool-change-type.enum.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

// Security: hashes only; the definition is upstream text and stays out of the audit ledger.
export interface IToolChange {
  workspaceId: WorkspaceId;
  changeType: ToolChangeType;
  toolId: ToolId;
  toolName: string;
  upstreamId: UpstreamId;
  upstreamNameAtEvent: string;
  oldHashes: FingerprintHashes | null;
  newHashes: FingerprintHashes | null;
  detectedBy: ToolChangeDetector;
  actorUserId: UserId | null;
  actorIp: string | null;
  toolHeld: boolean;
  occurredAt: Date;
  configVersion: bigint;
}

export interface IToolChangeOutboxRepository {
  record(changes: readonly IToolChange[]): Promise<void>;
}
