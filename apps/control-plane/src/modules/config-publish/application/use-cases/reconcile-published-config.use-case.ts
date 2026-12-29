import type { IFinishedPublication } from "../ports/repositories/publication-queue.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IConfigPublishTransaction } from "../ports/services/config-publish-transaction.port.ts";
import type { IConfigStore, IStoredPointer } from "../ports/services/config-store.port.ts";
import type {
  IReconcilePublishedConfig,
  IReconcilePublishedConfigResult,
} from "../ports/use-cases/reconcile-published-config.use-case.port.ts";

export class ReconcilePublishedConfigUseCase implements IReconcilePublishedConfig {
  readonly #transaction: IConfigPublishTransaction;
  readonly #store: IConfigStore;
  readonly #clock: IClock;

  constructor(deps: {
    transaction: IConfigPublishTransaction;
    store: IConfigStore;
    clock: IClock;
  }) {
    this.#transaction = deps.transaction;
    this.#store = deps.store;
    this.#clock = deps.clock;
  }

  async execute(): Promise<IReconcilePublishedConfigResult> {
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
  async #repair(publication: IFinishedPublication): Promise<boolean> {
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
    { workspaceId, version, publicationId, written }: IFinishedPublication,
    current: IStoredPointer | null,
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
