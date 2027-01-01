import type { IActivePolicyRepository } from "../../../../src/modules/policies/application/ports/repositories/active-policy.repository.port.ts";
import { PolicyVersionId } from "../../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryPoliciesStore } from "./in-memory-policies-store.ts";

export class InMemoryActivePolicyRepository implements IActivePolicyRepository {
  readonly #store: InMemoryPoliciesStore;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
  }

  findActiveVersionId(workspaceId: WorkspaceId): Promise<PolicyVersionId | null> {
    this.#store.calls.push("activePolicies.findActiveVersionId");
    const id = this.#store.activeVersions.get(workspaceId.value);
    return Promise.resolve(id === undefined ? null : PolicyVersionId.create(id));
  }
}
