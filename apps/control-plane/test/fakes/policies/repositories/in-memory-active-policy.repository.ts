import type { IActivePolicyRepository } from "../../../../src/modules/policies/application/ports/repositories/active-policy.repository.port.ts";
import { PolicyStatuses } from "../../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { PolicyVersionId } from "../../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryPoliciesStore } from "./in-memory-policies-store.ts";

export class InMemoryActivePolicyRepository implements IActivePolicyRepository {
  readonly #store: InMemoryPoliciesStore;
  #failure: Error | null = null;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  findActiveVersionId(workspaceId: WorkspaceId): Promise<PolicyVersionId | null> {
    this.#store.calls.push("activePolicies.findActiveVersionId");
    const id = this.#store.activeVersions.get(workspaceId.value);
    return Promise.resolve(id === undefined ? null : PolicyVersionId.create(id));
  }

  activate(versionId: PolicyVersionId): Promise<void> {
    this.#store.calls.push("activePolicies.activate");
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const version = this.#store.versions.get(versionId.value);
    if (version?.status !== PolicyStatuses.PUBLISHED) {
      return Promise.reject(new Error("Only a published version can become active"));
    }
    this.#store.activeVersions.set(version.workspaceId.value, versionId.value);
    return Promise.resolve();
  }
}
