import type {
  IToolsTransaction,
  IToolsTransactionRepositories,
} from "../../../../src/modules/upstreams/application/ports/services/tools-transaction.port.ts";
import { ToolFingerprintStatuses } from "../../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { InMemoryConfigChangeOutboxRepository } from "../repositories/in-memory-config-change-outbox.repository.ts";
import { InMemoryConfigPublicationRepository } from "../repositories/in-memory-config-publication.repository.ts";
import { InMemorySealedCredentialRepository } from "../repositories/in-memory-sealed-credential.repository.ts";
import { InMemoryToolChangeOutboxRepository } from "../repositories/in-memory-tool-change-outbox.repository.ts";
import { InMemoryToolFingerprintRepository } from "../repositories/in-memory-tool-fingerprint.repository.ts";
import { InMemoryToolRepository } from "../repositories/in-memory-tool.repository.ts";
import { InMemoryUpstreamCredentialRepository } from "../repositories/in-memory-upstream-credential.repository.ts";
import { InMemoryUpstreamRepository } from "../repositories/in-memory-upstream.repository.ts";
import type { InMemoryUpstreamsStore } from "../repositories/in-memory-upstreams-store.ts";

export class InMemoryToolsTransaction implements IToolsTransaction {
  readonly workspacesSeen: { workspaceId: WorkspaceId; userId: UserId }[] = [];
  readonly #store: InMemoryUpstreamsStore;
  readonly repositories: {
    upstreams: InMemoryUpstreamRepository;
    credentials: InMemoryUpstreamCredentialRepository;
    sealedCredentials: InMemorySealedCredentialRepository;
    tools: InMemoryToolRepository;
    fingerprints: InMemoryToolFingerprintRepository;
    configPublications: InMemoryConfigPublicationRepository;
    configChanges: InMemoryConfigChangeOutboxRepository;
    toolChanges: InMemoryToolChangeOutboxRepository;
  };

  isOpen = false;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
    this.repositories = {
      upstreams: new InMemoryUpstreamRepository(store),
      credentials: new InMemoryUpstreamCredentialRepository(store),
      sealedCredentials: new InMemorySealedCredentialRepository(store),
      tools: new InMemoryToolRepository(store),
      fingerprints: new InMemoryToolFingerprintRepository(store),
      configPublications: new InMemoryConfigPublicationRepository(store),
      configChanges: new InMemoryConfigChangeOutboxRepository(store),
      toolChanges: new InMemoryToolChangeOutboxRepository(store),
    };
  }

  async asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IToolsTransactionRepositories) => Promise<T>,
  ): Promise<T> {
    this.workspacesSeen.push({ ...scope });
    const before = this.#store.snapshot();
    this.isOpen = true;
    this.repositories.sealedCredentials.openFor(scope.workspaceId);
    try {
      const result = await work(this.repositories);
      this.#checkAtCommit();
      return result;
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
      this.repositories.sealedCredentials.openFor(null);
    }
  }

  // The real foreign keys and approval trigger are deferred, so they too run only at commit.
  #checkAtCommit(): void {
    for (const { tool } of this.#store.tools.values()) {
      for (const id of [tool.currentFingerprintId, tool.approvedFingerprintId]) {
        if (id !== null && !this.#store.fingerprints.has(id.value)) {
          throw new Error("A tool points at a fingerprint that is not stored");
        }
      }
      const approvedId = tool.approvedFingerprintId?.value;
      const approved = approvedId && this.#store.fingerprints.get(approvedId)?.fingerprint;
      if (approved && approved.status !== ToolFingerprintStatuses.APPROVED) {
        throw new Error("A tool's approved fingerprint was never approved");
      }
    }
    for (const { fingerprint } of this.#store.fingerprints.values()) {
      if (!this.#store.tools.has(fingerprint.toolId.value)) {
        throw new Error("A fingerprint points at a tool that is not stored");
      }
    }
  }
}
