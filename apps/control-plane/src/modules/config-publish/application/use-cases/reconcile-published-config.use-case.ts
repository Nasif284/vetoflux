import { DomainError, ErrorCodes } from "@vetoflux/errors";
import type { WrittenVersion } from "../ports/repositories/publication-queue.repository.port.ts";
import type { ConfigPublishTransaction } from "../ports/services/config-publish-transaction.port.ts";
import type { ConfigStore } from "../ports/services/config-store.port.ts";
import type {
  ReconcilePublishedConfig,
  ReconcilePublishedConfigResult,
} from "../ports/use-cases/reconcile-published-config.use-case.port.ts";

export class ReconcilePublishedConfigUseCase implements ReconcilePublishedConfig {
  readonly #transaction: ConfigPublishTransaction;
  readonly #store: ConfigStore;

  constructor(deps: { transaction: ConfigPublishTransaction; store: ConfigStore }) {
    this.#transaction = deps.transaction;
    this.#store = deps.store;
  }

  async execute(): Promise<ReconcilePublishedConfigResult> {
    const written = await this.#transaction.run(({ queue }) => queue.latestWritten());
    const result = { checked: written.length, requested: 0, failed: 0 };
    for (const publication of written) {
      try {
        if (await this.#isLost(publication)) {
          await this.#transaction.run(({ queue }) => queue.requestManual(publication.workspaceId));
          result.requested += 1;
        }
      } catch (error) {
        if (isUnreachable(error)) {
          throw error;
        }
        result.failed += 1;
      }
    }
    return result;
  }

  async #isLost({ workspaceId, version }: WrittenVersion): Promise<boolean> {
    const current = await this.#store.currentVersion(workspaceId);
    return current === null || version.isHigherThan(current);
  }
}

function isUnreachable(error: unknown): boolean {
  return error instanceof DomainError && error.code === ErrorCodes.DEPENDENCY_UNAVAILABLE;
}
