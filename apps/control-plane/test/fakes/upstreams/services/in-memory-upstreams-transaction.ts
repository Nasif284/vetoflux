import type {
  IUpstreamRepositories,
  IUpstreamsTransaction,
} from "../../../../src/modules/upstreams/application/ports/services/upstreams-transaction.port.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { InMemoryConfigChangeOutboxRepository } from "../repositories/in-memory-config-change-outbox.repository.ts";
import { InMemoryConfigPublicationRepository } from "../repositories/in-memory-config-publication.repository.ts";
import { InMemoryToolChangeOutboxRepository } from "../repositories/in-memory-tool-change-outbox.repository.ts";
import { InMemoryToolRepository } from "../repositories/in-memory-tool.repository.ts";
import { InMemoryUpstreamCredentialRepository } from "../repositories/in-memory-upstream-credential.repository.ts";
import { InMemoryUpstreamGrantRepository } from "../repositories/in-memory-upstream-grant.repository.ts";
import { InMemoryUpstreamRepository } from "../repositories/in-memory-upstream.repository.ts";
import type { InMemoryUpstreamsStore } from "../repositories/in-memory-upstreams-store.ts";

export class InMemoryUpstreamsTransaction implements IUpstreamsTransaction {
  readonly workspacesSeen: { workspaceId: WorkspaceId; userId: UserId }[] = [];
  readonly #store: InMemoryUpstreamsStore;
  readonly repositories: {
    upstreams: InMemoryUpstreamRepository;
    credentials: InMemoryUpstreamCredentialRepository;
    grants: InMemoryUpstreamGrantRepository;
    configPublications: InMemoryConfigPublicationRepository;
    configChanges: InMemoryConfigChangeOutboxRepository;
    tools: InMemoryToolRepository;
    toolChanges: InMemoryToolChangeOutboxRepository;
  };

  isOpen = false;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
    this.repositories = {
      upstreams: new InMemoryUpstreamRepository(store),
      credentials: new InMemoryUpstreamCredentialRepository(store),
      grants: new InMemoryUpstreamGrantRepository(store),
      configPublications: new InMemoryConfigPublicationRepository(store),
      configChanges: new InMemoryConfigChangeOutboxRepository(store),
      tools: new InMemoryToolRepository(store),
      toolChanges: new InMemoryToolChangeOutboxRepository(store),
    };
  }

  async asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IUpstreamRepositories) => Promise<T>,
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
