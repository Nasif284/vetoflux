import type {
  IAgentRepositories,
  IAgentsTransaction,
} from "../../../../src/modules/agents/application/ports/services/agents-transaction.port.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { InMemoryAgentGrantRepository } from "../repositories/in-memory-agent-grant.repository.ts";
import { InMemoryAgentKeyRepository } from "../repositories/in-memory-agent-key.repository.ts";
import { InMemoryAgentRepository } from "../repositories/in-memory-agent.repository.ts";
import type { InMemoryAgentsStore } from "../repositories/in-memory-agents-store.ts";
import { InMemoryConfigChangeOutboxRepository } from "../repositories/in-memory-config-change-outbox.repository.ts";
import { InMemoryConfigPublicationRepository } from "../repositories/in-memory-config-publication.repository.ts";
import { InMemoryGrantableToolRepository } from "../repositories/in-memory-grantable-tool.repository.ts";
import { InMemoryGrantableUpstreamRepository } from "../repositories/in-memory-grantable-upstream.repository.ts";

export class InMemoryAgentsTransaction implements IAgentsTransaction {
  readonly workspacesSeen: { workspaceId: WorkspaceId; userId: UserId }[] = [];
  readonly #store: InMemoryAgentsStore;
  readonly repositories: {
    agents: InMemoryAgentRepository;
    keys: InMemoryAgentKeyRepository;
    grants: InMemoryAgentGrantRepository;
    upstreams: InMemoryGrantableUpstreamRepository;
    tools: InMemoryGrantableToolRepository;
    configPublications: InMemoryConfigPublicationRepository;
    configChanges: InMemoryConfigChangeOutboxRepository;
  };

  isOpen = false;

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
    this.repositories = {
      agents: new InMemoryAgentRepository(store),
      keys: new InMemoryAgentKeyRepository(store),
      grants: new InMemoryAgentGrantRepository(store),
      upstreams: new InMemoryGrantableUpstreamRepository(store),
      tools: new InMemoryGrantableToolRepository(store),
      configPublications: new InMemoryConfigPublicationRepository(store),
      configChanges: new InMemoryConfigChangeOutboxRepository(store),
    };
  }

  async asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IAgentRepositories) => Promise<T>,
  ): Promise<T> {
    this.workspacesSeen.push({ ...scope });
    const before = this.#store.snapshot();
    this.isOpen = true;
    try {
      return await work(this.repositories);
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
    }
  }
}
