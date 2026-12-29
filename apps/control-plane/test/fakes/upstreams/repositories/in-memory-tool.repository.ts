import type {
  IToolRepository,
  IToolsFilter,
  IToolsPage,
  IToolWithHashes,
} from "../../../../src/modules/upstreams/application/ports/repositories/tool.repository.port.ts";
import type { Tool } from "../../../../src/modules/upstreams/domain/entities/tool.entity.ts";
import type { FingerprintHashes } from "../../../../src/modules/upstreams/domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolFingerprintId } from "../../../../src/modules/upstreams/domain/value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../../../../src/modules/upstreams/domain/value-objects/tool-id.value-object.ts";
import type { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { copyTool, type InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryToolRepository implements IToolRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;
  /** Counted on top of the stored tools, so a test need not store thousands. */
  extraLive = 0;
  readonly lockedIds: string[] = [];
  readonly lockedUpstreamIds: string[] = [];

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  listForUpstreamForUpdate(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
    archivedNames: readonly string[],
  ): Promise<IToolWithHashes[]> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.lockedUpstreamIds.push(upstreamId.value);
    const tools = this.#inWorkspace(workspaceId)
      .filter((tool) => tool.upstreamId.equals(upstreamId))
      .filter((tool) => !tool.isArchived() || archivedNames.includes(tool.name.value))
      .map((tool) => ({
        tool: copyTool(tool),
        current: this.#hashesOf(tool.currentFingerprintId),
        approved:
          tool.approvedFingerprintId === null ? null : this.#hashesOf(tool.approvedFingerprintId),
      }));
    return Promise.resolve(tools);
  }

  countLive(workspaceId: WorkspaceId): Promise<number> {
    const live = this.#inWorkspace(workspaceId).filter((tool) => !tool.isArchived());
    return Promise.resolve(live.length + this.extraLive);
  }

  insert(workspaceId: WorkspaceId, tools: readonly Tool[]): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const tool of tools) {
      const hasSameName = this.#inWorkspace(workspaceId).some(
        (stored) =>
          stored.upstreamId.equals(tool.upstreamId) && stored.name.value === tool.name.value,
      );
      if (hasSameName) {
        return Promise.reject(new Error("Duplicate tool name for the upstream"));
      }
      if (this.#store.tools.has(tool.id.value)) {
        return Promise.reject(new Error("Duplicate tool id"));
      }
      this.#save(workspaceId, copyTool(tool));
    }
    return Promise.resolve();
  }

  update(workspaceId: WorkspaceId, tools: readonly Tool[]): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const tool of tools) {
      if (this.#find(workspaceId, tool.id) === null) {
        return Promise.reject(new Error("Unknown tool id"));
      }
      this.#save(workspaceId, copyTool(tool));
    }
    return Promise.resolve();
  }

  clearApprovals(workspaceId: WorkspaceId, upstreamId: UpstreamId, now: Date): Promise<number> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const approved = this.#inWorkspace(workspaceId).filter(
      (tool) => tool.upstreamId.equals(upstreamId) && tool.approvedFingerprintId !== null,
    );
    for (const tool of approved) {
      const changes = { approvedFingerprintId: null, updatedAt: now, version: tool.version + 1 };
      this.#save(workspaceId, copyTool(tool, changes));
    }
    return Promise.resolve(approved.length);
  }

  markSeen(workspaceId: WorkspaceId, ids: readonly ToolId[], seenAt: Date): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const id of ids) {
      const tool = this.#find(workspaceId, id);
      if (tool === null) {
        return Promise.reject(new Error("Unknown tool id"));
      }
      this.#store.tools.set(id.value, {
        workspaceId: workspaceId.value,
        tool: copyTool(tool, { lastSeenAt: seenAt }),
      });
    }
    return Promise.resolve();
  }

  findById(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#find(workspaceId, id));
  }

  findForUpdate(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.lockedIds.push(id.value);
    return Promise.resolve(this.#find(workspaceId, id));
  }

  list(
    workspaceId: WorkspaceId,
    filter: IToolsFilter,
    pagination: Pagination,
  ): Promise<IToolsPage> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const { upstreamId, status } = filter;
    const matching = this.#inWorkspace(workspaceId)
      .filter((tool) => !tool.isArchived())
      .filter((tool) => upstreamId === null || tool.upstreamId.equals(upstreamId))
      .filter((tool) => status === null || tool.status === status)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const items = matching
      .slice(pagination.offset, pagination.offset + pagination.limit)
      .map((tool) => copyTool(tool));
    return Promise.resolve({ items, totalItems: matching.length });
  }

  #save(workspaceId: WorkspaceId, tool: Tool): void {
    this.#store.tools.set(tool.id.value, { workspaceId: workspaceId.value, tool });
  }

  #inWorkspace(workspaceId: WorkspaceId): Tool[] {
    return [...this.#store.tools.values()]
      .filter((stored) => stored.workspaceId === workspaceId.value)
      .map((stored) => stored.tool);
  }

  #find(workspaceId: WorkspaceId, id: ToolId): Tool | null {
    const found = this.#inWorkspace(workspaceId).find((tool) => tool.id.equals(id));
    return found === undefined ? null : copyTool(found);
  }

  #hashesOf(id: ToolFingerprintId): FingerprintHashes {
    const stored = this.#store.fingerprints.get(id.value);
    if (stored === undefined) {
      throw new Error("The tool points at a fingerprint that is not stored");
    }
    return stored.fingerprint.hashes;
  }
}
