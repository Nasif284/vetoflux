import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";

export interface ToolFingerprintsPage {
  items: ToolFingerprint[];
  totalItems: number;
}

export interface ToolFingerprintRepository {
  findByHashes(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    hashes: FingerprintHashes,
  ): Promise<ToolFingerprint | null>;

  /** Null for another tool's fingerprint. */
  findById(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    id: ToolFingerprintId,
  ): Promise<ToolFingerprint | null>;

  /** Null for another tool's fingerprint. */
  findForUpdate(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    id: ToolFingerprintId,
  ): Promise<ToolFingerprint | null>;

  /** Newest first. */
  listByTool(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    pagination: Pagination,
  ): Promise<ToolFingerprintsPage>;

  insert(workspaceId: WorkspaceId, fingerprint: ToolFingerprint): Promise<void>;

  /** Saves the review; throws `fingerprintAlreadyReviewed` if the stored one is not pending. */
  markReviewed(workspaceId: WorkspaceId, fingerprint: ToolFingerprint): Promise<void>;
}
