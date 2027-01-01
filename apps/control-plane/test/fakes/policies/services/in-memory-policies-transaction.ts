import type {
  IPoliciesTransaction,
  IPolicyRepositories,
} from "../../../../src/modules/policies/application/ports/services/policies-transaction.port.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { InMemoryActivePolicyRepository } from "../repositories/in-memory-active-policy.repository.ts";
import { InMemoryConfigChangeOutboxRepository } from "../repositories/in-memory-config-change-outbox.repository.ts";
import { InMemoryConfigPublicationRepository } from "../repositories/in-memory-config-publication.repository.ts";
import type { InMemoryPoliciesStore } from "../repositories/in-memory-policies-store.ts";
import { InMemoryPolicyRuleRepository } from "../repositories/in-memory-policy-rule.repository.ts";
import { InMemoryPolicyVersionRepository } from "../repositories/in-memory-policy-version.repository.ts";
import { InMemoryRuleTemplateRepository } from "../repositories/in-memory-rule-template.repository.ts";

export class InMemoryPoliciesTransaction implements IPoliciesTransaction {
  readonly workspacesSeen: { workspaceId: WorkspaceId; userId: UserId }[] = [];
  readonly repositories: {
    versions: InMemoryPolicyVersionRepository;
    rules: InMemoryPolicyRuleRepository;
    activePolicies: InMemoryActivePolicyRepository;
    templates: InMemoryRuleTemplateRepository;
    configPublications: InMemoryConfigPublicationRepository;
    configChanges: InMemoryConfigChangeOutboxRepository;
  };
  readonly #store: InMemoryPoliciesStore;
  #queue: Promise<unknown> = Promise.resolve();
  #isOpen = false;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
    this.repositories = {
      versions: new InMemoryPolicyVersionRepository(store),
      rules: new InMemoryPolicyRuleRepository(store),
      activePolicies: new InMemoryActivePolicyRepository(store),
      templates: new InMemoryRuleTemplateRepository(store),
      configPublications: new InMemoryConfigPublicationRepository(store),
      configChanges: new InMemoryConfigChangeOutboxRepository(store),
    };
  }

  get isOpen(): boolean {
    return this.#isOpen;
  }

  // One at a time, standing in for the draft row lock.
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IPolicyRepositories) => Promise<T>,
  ): Promise<T> {
    this.workspacesSeen.push({ ...scope });
    const run = this.#queue.then(async () => {
      const before = this.#store.snapshot();
      this.#isOpen = true;
      try {
        return await work(this.repositories);
      } catch (error) {
        this.#store.restore(before);
        throw error;
      } finally {
        this.#isOpen = false;
      }
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }
}
