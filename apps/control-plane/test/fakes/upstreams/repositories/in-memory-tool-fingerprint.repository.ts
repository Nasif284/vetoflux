import type {
  ToolFingerprintRepository,
  ToolFingerprintsPage,
} from "../../../../src/modules/upstreams/application/ports/repositories/tool-fingerprint.repository.port.ts";
import type { ToolFingerprint } from "../../../../src/modules/upstreams/domain/entities/tool-fingerprint.entity.ts";
import { ToolFingerprintStatuses } from "../../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { UpstreamsErrors } from "../../../../src/modules/upstreams/domain/errors/upstreams.errors.ts";
import type { FingerprintHashes } from "../../../../src/modules/upstreams/domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolFingerprintId } from "../../../../src/modules/upstreams/domain/value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../../../../src/modules/upstreams/domain/value-objects/tool-id.value-object.ts";
import type { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { copyFingerprint, type InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryToolFingerprintRepository implements ToolFingerprintRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;
  readonly lockedIds: string[] = [];

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  findByHashes(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    hashes: FingerprintHashes,
  ): Promise<ToolFingerprint | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const found = this.#ofTool(workspaceId, toolId).find((stored) => stored.hashes.equals(hashes));
    return Promise.resolve(found === undefined ? null : copyFingerprint(found));
  }

  findById(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    id: ToolFingerprintId,
  ): Promise<ToolFingerprint | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#find(workspaceId, toolId, id));
  }

  findForUpdate(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    id: ToolFingerprintId,
  ): Promise<ToolFingerprint | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.lockedIds.push(id.value);
    return Promise.resolve(this.#find(workspaceId, toolId, id));
  }

  listByTool(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    pagination: Pagination,
  ): Promise<ToolFingerprintsPage> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const matching = this.#ofTool(workspaceId, toolId).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
    const items = matching
      .slice(pagination.offset, pagination.offset + pagination.limit)
      .map((fingerprint) => copyFingerprint(fingerprint));
    return Promise.resolve({ items, totalItems: matching.length });
  }

  insert(workspaceId: WorkspaceId, fingerprint: ToolFingerprint): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const isKnown = this.#ofTool(workspaceId, fingerprint.toolId).some((stored) =>
      stored.hashes.equals(fingerprint.hashes),
    );
    if (isKnown || this.#store.fingerprints.has(fingerprint.id.value)) {
      return Promise.reject(new Error("Duplicate tool fingerprint"));
    }
    this.#store.fingerprints.set(fingerprint.id.value, {
      workspaceId: workspaceId.value,
      fingerprint: copyFingerprint(fingerprint),
    });
    return Promise.resolve();
  }

  markReviewed(workspaceId: WorkspaceId, fingerprint: ToolFingerprint): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    if (
      fingerprint.status === ToolFingerprintStatuses.PENDING_REVIEW ||
      fingerprint.reviewedBy === null
    ) {
      return Promise.reject(new Error("The fingerprint to save has no review"));
    }
    const stored = this.#find(workspaceId, fingerprint.toolId, fingerprint.id);
    if (stored?.status !== ToolFingerprintStatuses.PENDING_REVIEW) {
      return Promise.reject(UpstreamsErrors.fingerprintAlreadyReviewed());
    }
    this.#store.fingerprints.set(fingerprint.id.value, {
      workspaceId: workspaceId.value,
      fingerprint: copyFingerprint(fingerprint),
    });
    return Promise.resolve();
  }

  #ofTool(workspaceId: WorkspaceId, toolId: ToolId): ToolFingerprint[] {
    return [...this.#store.fingerprints.values()]
      .filter((stored) => stored.workspaceId === workspaceId.value)
      .map((stored) => stored.fingerprint)
      .filter((fingerprint) => fingerprint.toolId.equals(toolId));
  }

  #find(workspaceId: WorkspaceId, toolId: ToolId, id: ToolFingerprintId): ToolFingerprint | null {
    const found = this.#ofTool(workspaceId, toolId).find((stored) => stored.id.equals(id));
    return found === undefined ? null : copyFingerprint(found);
  }
}
