import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolSummary } from "./get-tool.use-case.port.ts";

export interface RejectToolFingerprintInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  toolId: string;
  fingerprintId: string;
}

export type RejectToolFingerprintResult = ToolSummary;

export interface RejectToolFingerprint {
  execute(input: RejectToolFingerprintInput): Promise<RejectToolFingerprintResult>;
}

export const REJECT_TOOL_FINGERPRINT = Symbol("RejectToolFingerprint");
