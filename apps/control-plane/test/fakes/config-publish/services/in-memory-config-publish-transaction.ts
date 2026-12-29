import type {
  IConfigPublishRepositories,
  IConfigPublishTransaction,
} from "../../../../src/modules/config-publish/application/ports/services/config-publish-transaction.port.ts";
import type { InMemoryBundleSourceRepository } from "../repositories/in-memory-bundle-source.repository.ts";
import type { InMemoryPublicationQueueRepository } from "../repositories/in-memory-publication-queue.repository.ts";

/** Restores the queue when the work or the commit fails, like a rollback. */
export class InMemoryConfigPublishTransaction implements IConfigPublishTransaction {
  readonly #queue: InMemoryPublicationQueueRepository;
  readonly #source: InMemoryBundleSourceRepository;
  #commitError: Error | null = null;
  #beginError: Error | null = null;

  constructor(repositories: {
    queue: InMemoryPublicationQueueRepository;
    source: InMemoryBundleSourceRepository;
  }) {
    this.#queue = repositories.queue;
    this.#source = repositories.source;
  }

  failNextCommit(error: Error): void {
    this.#commitError = error;
  }

  failNextBegin(error: Error): void {
    this.#beginError = error;
  }

  async run<T>(work: (repositories: IConfigPublishRepositories) => Promise<T>): Promise<T> {
    if (this.#beginError !== null) {
      const error = this.#beginError;
      this.#beginError = null;
      throw error;
    }
    const rollBack = this.#queue.save();
    try {
      const result = await work({ queue: this.#queue, source: this.#source });
      if (this.#commitError !== null) {
        const error = this.#commitError;
        this.#commitError = null;
        throw error;
      }
      return result;
    } catch (error) {
      rollBack();
      throw error;
    }
  }
}
