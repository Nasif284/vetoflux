import type { FinishedPublication } from "../ports/repositories/publication-queue.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { ConfigPublishTransaction } from "../ports/services/config-publish-transaction.port.ts";
import type { ConfigStore, StoredPointer } from "../ports/services/config-store.port.ts";
import type {
  ReconcilePublishedConfig,
  ReconcilePublishedConfigResult,
} from "../ports/use-cases/reconcile-published-config.use-case.port.ts";

export class ReconcilePublishedConfigUseCase implements ReconcilePublishedConfig {
  readonly #transaction: ConfigPublishTransaction;
  readonly #store: ConfigStore;
  readonly #clock: Clock;

  constructor(deps: { transaction: ConfigPublishTransaction; store: ConfigStore; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#store = deps.store;
    this.#clock = deps.clock;
  }

  async execute(): Promise<ReconcilePublishedConfigResult> {
    const finished = await this.#transaction.run(({ queue }) => queue.latestFinished());
    const result = { checked: finished.length, requested: 0, failed: 0 };
    for (const publication of finished) {
      try {
        if (await this.#repair(publication)) {
          result.requested += 1;
        }
      } catch (error) {
        if (!(await this.#store.isReachable())) {
          throw error;
        }
        result.failed += 1;
      }
    }
    return result;
  }

  /** True when a new publication was requested. */
  async #repair(publication: FinishedPublication): Promise<boolean> {
    const { workspaceId, version } = publication;
    const current = await this.#store.current(workspaceId);
    if (await this.#isIntact(publication, current)) {
      return false;
    }
    return this.#transaction.run(async ({ queue }) => {
      // A change made since the first read publishes itself and explains the difference.
      if (!(await queue.isNewest(workspaceId, version))) {
        return false;
      }
      await queue.requestRepublish(workspaceId, current?.version ?? null);
      return true;
    });
  }

  async #isIntact(
    { workspaceId, version, publicationId, written }: FinishedPublication,
    current: StoredPointer | null,
  ): Promise<boolean> {
    if (
      !written ||
      current === null ||
      current.needsRetry ||
      !current.version.equals(version) ||
      current.publicationId !== publicationId
    ) {
      return false;
    }
    const keyHashes = await this.#transaction.run(({ source }) =>
      source.activeKeyHashes(workspaceId, this.#clock.now()),
    );
    return this.#store.holds(workspaceId, version, keyHashes);
  }
}
