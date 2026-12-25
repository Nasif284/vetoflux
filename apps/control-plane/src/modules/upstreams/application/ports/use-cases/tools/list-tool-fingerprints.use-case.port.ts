import type { PageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolFingerprintStatus } from "../../../../domain/enums/tool-fingerprint-status.enum.ts";

export interface ListToolFingerprintsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  toolId: string;
  page?: number;
  limit?: number;
}

export interface ToolFingerprintSummary {
  id: string;
  toolId: string;
  descriptionHash: Uint8Array;
  schemaHash: Uint8Array;
  /** Untrusted JSON from the upstream. */
  definition: Record<string, unknown>;
  status: ToolFingerprintStatus;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  isCurrent: boolean;
  isApproved: boolean;
}

export interface ListToolFingerprintsResult extends PageInfo {
  items: ToolFingerprintSummary[];
}

export interface ListToolFingerprints {
  execute(input: ListToolFingerprintsInput): Promise<ListToolFingerprintsResult>;
}

export const LIST_TOOL_FINGERPRINTS = Symbol("ListToolFingerprints");
