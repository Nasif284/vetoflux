import type { IPendingWorkspace } from "../ports/repositories/publication-queue.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IConfigPublishTransaction } from "../ports/services/config-publish-transaction.port.ts";
import type { IConfigStore } from "../ports/services/config-store.port.ts";
import type {
  IApplyPendingRevocations,
  IApplyPendingRevocationsResult,
} from "../ports/use-cases/apply-pending-revocations.use-case.port.ts";

// Older revocations were applied by earlier runs, and every publish applies all of them again.
const MAX_KEYS_PER_WORKSPACE = 5_000;
const RETRY_AFTER_MS = 30_000;
const MAX_FAILURES_PER_RUN = 3;

interface IProgress {
  /** The newest pending version whose revocations are applied. */
  applied: bigint | null;
  retryAt: number;
}

export class ApplyPendingRevocationsUseCase implements IApplyPendingRevocations {
  readonly #transaction: IConfigPublishTransaction;
  readonly #store: IConfigStore;
  readonly #clock: IClock;
  #progress = new Map<string, IProgress>();

  constructor(deps: {
    transaction: IConfigPublishTransaction;
    store: IConfigStore;
    clock: IClock;
  }) {
    this.#transaction = deps.transaction;
    this.#store = deps.store;
    this.#clock = deps.clock;
  }

  async execute(): Promise<IApplyPendingRevocationsResult> {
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

  async #apply({ workspaceId, newestPending }: IPendingWorkspace): Promise<void> {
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

  #isDue({ workspaceId, newestPending }: IPendingWorkspace): boolean {
    const progress = this.#progress.get(workspaceId.value);
    return (
      progress === undefined ||
      (progress.applied !== newestPending.value && progress.retryAt <= this.#clock.now().getTime())
    );
  }

  #postpone({ workspaceId }: IPendingWorkspace): void {
    const retryAt = this.#clock.now().getTime() + RETRY_AFTER_MS;
    this.#progress.set(workspaceId.value, { applied: null, retryAt });
  }

  #forgetAllExcept(pending: readonly IPendingWorkspace[]): void {
    const ids = new Set(pending.map(({ workspaceId }) => workspaceId.value));
    this.#progress = new Map([...this.#progress].filter(([id]) => ids.has(id)));
  }

  #waitedMs(oldest: IPendingWorkspace | undefined): number | null {
    return oldest === undefined
      ? null
      : Math.max(0, this.#clock.now().getTime() - oldest.oldestPendingAt.getTime());
  }
}
