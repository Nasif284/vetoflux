import type {
  INewDraft,
  IPolicyVersionRepository,
  IPolicyVersionsPage,
} from "../../../../src/modules/policies/application/ports/repositories/policy-version.repository.port.ts";
import { PolicyVersion } from "../../../../src/modules/policies/domain/entities/policy-version.entity.ts";
import { PolicyStatuses } from "../../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { PoliciesErrors } from "../../../../src/modules/policies/domain/errors/policies.errors.ts";
import type { CompiledPolicy } from "../../../../src/modules/policies/domain/value-objects/compiled-policy.value-object.ts";
import type { PolicyVersionId } from "../../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { PolicyVersionNo } from "../../../../src/modules/policies/domain/value-objects/policy-version-no.value-object.ts";
import type { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { copyVersion, type InMemoryPoliciesStore } from "./in-memory-policies-store.ts";

export class InMemoryPolicyVersionRepository implements IPolicyVersionRepository {
  readonly #store: InMemoryPoliciesStore;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
  }

  insertDraft(draft: INewDraft): Promise<PolicyVersion> {
    this.#store.calls.push("versions.insertDraft");
    if (this.#store.draftOf(draft.workspaceId) !== undefined) {
      return Promise.reject(PoliciesErrors.draftExists());
    }
    // Discarded versions count too, so a number is never used twice.
    const earlier = this.#store.versionsOf(draft.workspaceId);
    const highest = Math.max(0, ...earlier.map((stored) => stored.versionNo.value));
    const version = PolicyVersion.startDraft({
      ...draft,
      versionNo: PolicyVersionNo.create(highest + 1),
      version: Math.max(0, ...earlier.map((stored) => stored.version)) + 1,
    });
    this.#store.versions.set(draft.id.value, version);
    return Promise.resolve(copyVersion(version));
  }

  findById(workspaceId: WorkspaceId, id: PolicyVersionId): Promise<PolicyVersion | null> {
    this.#store.calls.push("versions.findById");
    const stored = this.#store.versionsOf(workspaceId).find((version) => version.id.equals(id));
    return Promise.resolve(stored === undefined ? null : copyVersion(stored));
  }

  findByNumber(
    workspaceId: WorkspaceId,
    versionNo: PolicyVersionNo,
  ): Promise<PolicyVersion | null> {
    this.#store.calls.push("versions.findByNumber");
    const stored = this.#store
      .versionsOf(workspaceId)
      .find((version) => version.versionNo.equals(versionNo));
    return Promise.resolve(stored === undefined ? null : copyVersion(stored));
  }

  findActive(workspaceId: WorkspaceId): Promise<PolicyVersion | null> {
    this.#store.calls.push("versions.findActive");
    const activeId = this.#store.activeVersions.get(workspaceId.value);
    const stored = this.#store.versionsOf(workspaceId).find(({ id }) => id.value === activeId);
    return Promise.resolve(stored === undefined ? null : copyVersion(stored));
  }

  listPage(workspaceId: WorkspaceId, pagination: Pagination): Promise<IPolicyVersionsPage> {
    this.#store.calls.push("versions.listPage");
    const newestFirst = this.#store
      .versionsOf(workspaceId)
      .sort((a, b) => b.versionNo.value - a.versionNo.value);
    const page = newestFirst.slice(pagination.offset, pagination.offset + pagination.limit);
    return Promise.resolve({
      items: page.map((stored) => copyVersion(stored)),
      totalItems: newestFirst.length,
    });
  }

  findDraft(workspaceId: WorkspaceId): Promise<PolicyVersion | null> {
    this.#store.calls.push("versions.findDraft");
    return Promise.resolve(this.#draft(workspaceId));
  }

  findDraftForUpdate(workspaceId: WorkspaceId): Promise<PolicyVersion | null> {
    this.#store.calls.push("versions.findDraftForUpdate");
    return Promise.resolve(this.#draft(workspaceId));
  }

  updateDraft(version: PolicyVersion): Promise<void> {
    this.#store.calls.push("versions.updateDraft");
    const stored = this.#store.versions.get(version.id.value);
    if (
      stored === undefined ||
      !stored.workspaceId.equals(version.workspaceId) ||
      stored.status !== PolicyStatuses.DRAFT
    ) {
      return Promise.reject(new Error("Only a stored draft of this workspace can be updated"));
    }
    this.#store.versions.set(version.id.value, copyVersion(version));
    if (version.validatedAt === null) {
      this.#store.bundles.delete(version.id.value);
    }
    return Promise.resolve();
  }

  saveValidation(version: PolicyVersion, policy: CompiledPolicy): Promise<void> {
    this.#store.calls.push("versions.saveValidation");
    const stored = this.#store.versions.get(version.id.value);
    const { validatedAt, updatedAt } = version;
    if (
      stored === undefined ||
      !stored.workspaceId.equals(version.workspaceId) ||
      stored.status !== PolicyStatuses.DRAFT ||
      stored.version !== version.version ||
      validatedAt === null
    ) {
      return Promise.reject(new Error("The policy draft to validate was not found."));
    }
    this.#store.versions.set(version.id.value, copyVersion(stored, { validatedAt, updatedAt }));
    this.#store.bundles.set(version.id.value, policy);
    return Promise.resolve();
  }

  supersedePublished(workspaceId: WorkspaceId): Promise<void> {
    this.#store.calls.push("versions.supersedePublished");
    for (const stored of this.#store.versionsOf(workspaceId)) {
      if (stored.status === PolicyStatuses.PUBLISHED) {
        const superseded = copyVersion(stored, { status: PolicyStatuses.SUPERSEDED });
        this.#store.versions.set(stored.id.value, superseded);
      }
    }
    return Promise.resolve();
  }

  publishDraft(version: PolicyVersion): Promise<void> {
    this.#store.calls.push("versions.publishDraft");
    const stored = this.#store.versions.get(version.id.value);
    if (
      stored === undefined ||
      !stored.workspaceId.equals(version.workspaceId) ||
      stored.status !== PolicyStatuses.DRAFT ||
      stored.version !== version.version ||
      stored.validatedAt === null
    ) {
      return Promise.reject(new Error("The policy draft to publish was not found."));
    }
    const isSecond = this.#store
      .versionsOf(version.workspaceId)
      .some(({ status }) => status === PolicyStatuses.PUBLISHED);
    if (isSecond) {
      // Mirrors the unique index on the published version.
      return Promise.reject(new Error("The workspace already has a published version"));
    }
    this.#store.versions.set(version.id.value, copyVersion(version));
    return Promise.resolve();
  }

  #draft(workspaceId: WorkspaceId): PolicyVersion | null {
    const draft = this.#store.draftOf(workspaceId);
    return draft === undefined ? null : copyVersion(draft);
  }
}
