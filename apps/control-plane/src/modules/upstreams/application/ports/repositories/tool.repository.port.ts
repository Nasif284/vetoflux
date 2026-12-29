import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { Tool } from "../../../domain/entities/tool.entity.ts";
import type { ToolListFilter } from "../../../domain/enums/tool-list-filter.enum.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface IToolWithHashes {
  tool: Tool;
  current: FingerprintHashes;
  approved: FingerprintHashes | null;
}

export interface IToolsFilter {
  upstreamId: UpstreamId | null;
  status: ToolListFilter | null;
}

export interface IToolsPage {
  items: Tool[];
  totalItems: number;
}

export interface IToolRepository {
  /** The live tools and the archived ones with a given name, locked until the transaction ends. */
  listForUpstreamForUpdate(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
    archivedNames: readonly string[],
  ): Promise<IToolWithHashes[]>;

  /** Every upstream's tools, without the archived ones. */
  countLive(workspaceId: WorkspaceId): Promise<number>;

  /** The tools' fingerprints may be inserted after them, in the same transaction. */
  insert(workspaceId: WorkspaceId, tools: readonly Tool[]): Promise<void>;

  update(workspaceId: WorkspaceId, tools: readonly Tool[]): Promise<void>;

  /** Withdraws every approval of the upstream's tools, archived ones too; returns how many. */
  clearApprovals(workspaceId: WorkspaceId, upstreamId: UpstreamId, now: Date): Promise<number>;

  /** Sets only the last-seen time, for tools whose definition did not change. */
  markSeen(workspaceId: WorkspaceId, ids: readonly ToolId[], seenAt: Date): Promise<void>;

  /** Also returns an archived tool; the use case decides what that means. */
  findById(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null>;

  findForUpdate(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null>;

  /** Archived tools are left out. */
  list(workspaceId: WorkspaceId, filter: IToolsFilter, pagination: Pagination): Promise<IToolsPage>;
}
