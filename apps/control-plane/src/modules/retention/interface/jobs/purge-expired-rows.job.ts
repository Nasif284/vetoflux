import type { Logger } from "@vetoflux/logger";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type {
  IPurgeExpiredRows,
  IPurgeExpiredRowsResult,
} from "../../application/ports/use-cases/purge-expired-rows.use-case.port.ts";

export interface IPurgeExpiredRowsJobSettings {
  intervalMs: number;
  batchSize: number;
}

export class PurgeExpiredRowsJob {
  readonly #purgeExpiredRows: Pick<IPurgeExpiredRows, "execute">;
  readonly #logger: Logger;
  readonly #settings: IPurgeExpiredRowsJobSettings;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    purgeExpiredRows: Pick<IPurgeExpiredRows, "execute">;
    logger: Logger;
    settings: IPurgeExpiredRowsJobSettings;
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
    let result: IPurgeExpiredRowsResult;
    try {
      result = await this.#purgeExpiredRows.execute({ batchSize: this.#settings.batchSize });
    } catch (error) {
      this.#logger.error({ error_code: errorCodeOf(error) }, "Clean-up run failed");
      return;
    }
    const deleted =
      result.signupRequests +
      result.invites +
      result.emails +
      result.idempotencyKeys +
      result.rateLimitCounters +
      result.outboxEvents;
    if (deleted > 0) {
      this.#logger.info({ ...result }, "Clean-up deleted expired rows");
    }
  }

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
