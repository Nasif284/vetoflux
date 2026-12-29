import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IToolSummary } from "./get-tool.use-case.port.ts";

export interface IApproveToolFingerprintInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  toolId: string;
  fingerprintId: string;
}

export type ApproveToolFingerprintResult = IToolSummary;

export interface IApproveToolFingerprint {
  execute(input: IApproveToolFingerprintInput): Promise<ApproveToolFingerprintResult>;
}

export const APPROVE_TOOL_FINGERPRINT = Symbol("ApproveToolFingerprint");
