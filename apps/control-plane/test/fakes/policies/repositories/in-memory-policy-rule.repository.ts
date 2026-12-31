import type { IPolicyRuleRepository } from "../../../../src/modules/policies/application/ports/repositories/policy-rule.repository.port.ts";
import type { PolicyRule } from "../../../../src/modules/policies/domain/entities/policy-rule.entity.ts";
import { PolicyStatuses } from "../../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import type { PolicyVersionId } from "../../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryPoliciesStore } from "./in-memory-policies-store.ts";

export class InMemoryPolicyRuleRepository implements IPolicyRuleRepository {
  readonly #store: InMemoryPoliciesStore;
  #failure: Error | null = null;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  listOf(workspaceId: WorkspaceId, versionId: PolicyVersionId): Promise<PolicyRule[]> {
    this.#store.calls.push("rules.listOf");
    const version = this.#store.versions.get(versionId.value);
    if (version === undefined || !version.workspaceId.equals(workspaceId)) {
      return Promise.resolve([]);
    }
    // Reversed: the port promises no order, so a caller that relies on one fails.
    return Promise.resolve([...this.#store.rulesOf(versionId.value)].reverse());
  }

  replaceAll(
    workspaceId: WorkspaceId,
    versionId: PolicyVersionId,
    rules: readonly PolicyRule[],
  ): Promise<void> {
    this.#store.calls.push("rules.replaceAll");
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const version = this.#store.versions.get(versionId.value);
    if (
      version === undefined ||
      !version.workspaceId.equals(workspaceId) ||
      version.status !== PolicyStatuses.DRAFT ||
      version.validatedAt !== null
    ) {
      // Mirrors the database trigger on policy_rules.
      return Promise.reject(new Error("Rules change only on a draft without a compiled bundle"));
    }
    if (new Set(rules.map((rule) => rule.key.value)).size !== rules.length) {
      return Promise.reject(new Error("Duplicate rule key in one version"));
    }
    this.#store.rules.set(versionId.value, [...rules]);
    return Promise.resolve();
  }
}
