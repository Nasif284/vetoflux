import type { Logger } from "@vetoflux/logger";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type {
  PurgeExpiredRows,
  PurgeExpiredRowsResult,
} from "../../application/use-cases/purge-expired-rows.use-case.ts";

export interface PurgeExpiredRowsJobSettings {
  /** Time between runs; the first run is at start. */
  intervalMs: number;
  /** The most rows one delete statement removes. */
  batchSize: number;
}

/**
 * Runs the clean-up at start and then every interval, one run at a time. Runs are idempotent,
 * so several workers doing it at once only repeat each other's deletes.
 */
export class PurgeExpiredRowsJob {
  readonly #purgeExpiredRows: Pick<PurgeExpiredRows, "execute">;
  readonly #logger: Logger;
  readonly #settings: PurgeExpiredRowsJobSettings;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    purgeExpiredRows: Pick<PurgeExpiredRows, "execute">;
    logger: Logger;
    settings: PurgeExpiredRowsJobSettings;
  }) {
    this.#purgeExpiredRows = deps.purgeExpiredRows;
    this.#logger = deps.logger;
    this.#settings = deps.settings;
  }

  start(): void {
    if (this.#loop !== null) {
      throw new Error("PurgeExpiredRowsJob is already started.");
    }
    this.#running = true;
    this.#loop = this.#run();
  }

  /** Stops the loop; resolves once the run in progress, if any, has finished. */
  async stop(): Promise<void> {
    this.#running = false;
    this.#wake?.();
    await this.#loop;
  }

  async #run(): Promise<void> {
    while (this.#running) {
      await this.#runOnce();
      await this.#sleep(this.#settings.intervalMs);
    }
  }

  async #runOnce(): Promise<void> {
    let result: PurgeExpiredRowsResult;
    try {
      result = await this.#purgeExpiredRows.execute({ batchSize: this.#settings.batchSize });
    } catch (error) {
      // A failed run is retried at the next interval; the next run deletes what this one missed.
      this.#logger.error({ error_code: errorCodeOf(error) }, "Clean-up run failed");
      return;
    }
    const deleted = result.signupRequests + result.invites + result.emails + result.idempotencyKeys;
    if (deleted > 0) {
      this.#logger.info({ ...result }, "Clean-up deleted expired rows");
    }
  }

  // A sleep that stop() can cut short, so shutdown never waits for a whole interval.
  #sleep(ms: number): Promise<void> {
    if (!this.#running) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.#wake = () => {
        clearTimeout(timer);
        resolve();
      };
    }).finally(() => {
      this.#wake = null;
    });
  }
}
