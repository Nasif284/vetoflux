import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { Tool } from "../../../domain/entities/tool.entity.ts";
import type { ToolListFilter } from "../../../domain/enums/tool-list-filter.enum.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface ToolWithHashes {
  tool: Tool;
  current: FingerprintHashes;
  approved: FingerprintHashes | null;
}

export interface ToolsFilter {
  upstreamId: UpstreamId | null;
  status: ToolListFilter | null;
}

export interface ToolsPage {
  items: Tool[];
  totalItems: number;
}

export interface ToolRepository {
  /** Every tool of the upstream, archived ones too, locked until the transaction ends. */
  listForUpstreamForUpdate(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
  ): Promise<ToolWithHashes[]>;

  /** The tool's fingerprint may be inserted after it, in the same transaction. */
  insert(workspaceId: WorkspaceId, tool: Tool): Promise<void>;

  update(workspaceId: WorkspaceId, tool: Tool): Promise<void>;

  /** Sets only the last-seen time, for tools whose definition did not change. */
  markSeen(workspaceId: WorkspaceId, ids: readonly ToolId[], seenAt: Date): Promise<void>;

  /** Also returns an archived tool; the use case decides what that means. */
  findById(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null>;

  findForUpdate(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null>;

  /** Archived tools are left out. */
  list(workspaceId: WorkspaceId, filter: ToolsFilter, pagination: Pagination): Promise<ToolsPage>;
}
