import type { PendingWorkspace } from "../ports/repositories/publication-queue.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { ConfigPublishTransaction } from "../ports/services/config-publish-transaction.port.ts";
import type { ConfigStore } from "../ports/services/config-store.port.ts";
import type {
  ApplyPendingRevocations,
  ApplyPendingRevocationsResult,
} from "../ports/use-cases/apply-pending-revocations.use-case.port.ts";

// Older revocations were applied by earlier runs, and every publish applies all of them again.
const MAX_KEYS_PER_WORKSPACE = 5_000;
const RETRY_AFTER_MS = 30_000;
const MAX_FAILURES_PER_RUN = 3;

interface Progress {
  /** The newest pending version whose revocations are applied. */
  applied: bigint | null;
  retryAt: number;
}

export class ApplyPendingRevocationsUseCase implements ApplyPendingRevocations {
  readonly #transaction: ConfigPublishTransaction;
  readonly #store: ConfigStore;
  readonly #clock: Clock;
  #progress = new Map<string, Progress>();

  constructor(deps: { transaction: ConfigPublishTransaction; store: ConfigStore; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#store = deps.store;
    this.#clock = deps.clock;
  }

  async execute(): Promise<ApplyPendingRevocationsResult> {
    const pending = await this.#transaction.run(({ queue }) => queue.pendingWorkspaces());
    this.#forgetAllExcept(pending);
    let failed = 0;
    for (const workspace of pending.filter((candidate) => this.#isDue(candidate))) {
      try {
        await this.#apply(workspace);
      } catch (error) {
        if (!(await this.#store.isReachable())) {
          throw error;
        }
        this.#postpone(workspace);
        failed += 1;
        // Slow failures must not hold up publishing; the next run continues with the others.
        if (failed === MAX_FAILURES_PER_RUN) {
          break;
        }
      }
    }
    return { pending: pending.length, oldestPendingMs: this.#waitedMs(pending[0]), failed };
  }

  async #apply({ workspaceId, newestPending }: PendingWorkspace): Promise<void> {
    const applied = await this.#transaction.run(async ({ queue, source }) => {
      // Security: without the lock, a publisher with an older snapshot could index the key again.
      if (!(await queue.tryLockWorkspace(workspaceId))) {
        return false;
      }
      const now = this.#clock.now();
      const hashes = await source.inactiveKeyHashes(workspaceId, now, MAX_KEYS_PER_WORKSPACE);
      await this.#store.deleteKeyIndex(hashes);
      return true;
    });
    if (applied) {
      this.#progress.set(workspaceId.value, { applied: newestPending.value, retryAt: 0 });
    }
  }

  #isDue({ workspaceId, newestPending }: PendingWorkspace): boolean {
    const progress = this.#progress.get(workspaceId.value);
    return (
      progress === undefined ||
      (progress.applied !== newestPending.value && progress.retryAt <= this.#clock.now().getTime())
    );
  }

  #postpone({ workspaceId }: PendingWorkspace): void {
    const retryAt = this.#clock.now().getTime() + RETRY_AFTER_MS;
    this.#progress.set(workspaceId.value, { applied: null, retryAt });
  }

  #forgetAllExcept(pending: readonly PendingWorkspace[]): void {
    const ids = new Set(pending.map(({ workspaceId }) => workspaceId.value));
    this.#progress = new Map([...this.#progress].filter(([id]) => ids.has(id)));
  }

  #waitedMs(oldest: PendingWorkspace | undefined): number | null {
    return oldest === undefined
      ? null
      : Math.max(0, this.#clock.now().getTime() - oldest.oldestPendingAt.getTime());
  }
}
