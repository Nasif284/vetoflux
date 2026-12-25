import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolSummary } from "./get-tool.use-case.port.ts";

export interface ApproveToolFingerprintInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  toolId: string;
  fingerprintId: string;
}

export type ApproveToolFingerprintResult = ToolSummary;

export interface ApproveToolFingerprint {
  execute(input: ApproveToolFingerprintInput): Promise<ApproveToolFingerprintResult>;
}

export const APPROVE_TOOL_FINGERPRINT = Symbol("ApproveToolFingerprint");
