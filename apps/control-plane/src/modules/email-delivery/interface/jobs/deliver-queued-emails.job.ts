import type { Logger } from "@vetoflux/logger";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type { DeliverQueuedEmails } from "../../application/use-cases/deliver-queued-emails.use-case.ts";

export interface DeliverQueuedEmailsJobSettings {
  /** The most emails handled in one batch (one log line); at least 1. */
  batchSize: number;
  /** How long to sleep when nothing was due (`EMAIL_POLL_INTERVAL_MS`). */
  pollIntervalMs: number;
  /** The longest wait after repeated failures, such as the database being down. */
  maxBackoffMs: number;
}

/**
 * The email worker's poll loop (spec §3.7). One loop per process, so two batches never run at
 * once. Each call claims and sends at most one email, so `stop()` waits only for the email in
 * flight, which the sender's own timeout bounds.
 */
export class DeliverQueuedEmailsJob {
  readonly #deliverQueuedEmails: Pick<DeliverQueuedEmails, "execute">;
  readonly #logger: Logger;
  readonly #settings: DeliverQueuedEmailsJobSettings;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    deliverQueuedEmails: Pick<DeliverQueuedEmails, "execute">;
    logger: Logger;
    settings: DeliverQueuedEmailsJobSettings;
  }) {
    this.#deliverQueuedEmails = deps.deliverQueuedEmails;
    this.#logger = deps.logger;
    this.#settings = deps.settings;
  }

  start(): void {
    if (this.#loop !== null) {
      throw new Error("DeliverQueuedEmailsJob is already started.");
    }
    this.#running = true;
    this.#loop = this.#run();
  }

  /** Stops claiming emails; resolves once the email in flight, if any, has finished. */
  async stop(): Promise<void> {
    this.#running = false;
    this.#wake?.();
    await this.#loop;
  }

  async #run(): Promise<void> {
    let failuresInARow = 0;
    while (this.#running) {
      const outcome = await this.#runBatch();
      if (outcome === "failed") {
        failuresInARow += 1;
        await this.#sleep(this.#backoffMs(failuresInARow));
        continue;
      }
      failuresInARow = 0;
      if (outcome === "nothing-due") {
        await this.#sleep(this.#settings.pollIntervalMs);
      }
    }
  }

  async #runBatch(): Promise<"full" | "nothing-due" | "failed"> {
    const totals = { sent: 0, retried: 0, failed: 0 };
    let linkOffOrigin = 0;
    let outcome: "full" | "nothing-due" | "failed" = "full";
    for (let i = 0; i < this.#settings.batchSize && this.#running; i += 1) {
      try {
        const result = await this.#deliverQueuedEmails.execute({ max: 1 });
        totals.sent += result.sent;
        totals.retried += result.retried;
        totals.failed += result.failed;
        linkOffOrigin += result.linkOffOrigin;
        if (result.sent + result.retried + result.failed === 0) {
          outcome = "nothing-due";
          break;
        }
      } catch (error) {
        // Security: only the code or class name is logged. A driver's message can quote SQL
        // parameters, which may hold an address or a link.
        this.#logger.error({ error_code: errorCodeOf(error) }, "Email batch failed");
        outcome = "failed";
        break;
      }
    }
    if (totals.sent + totals.retried + totals.failed > 0) {
      this.#logger.info(totals, "Email batch delivered");
    }
    if (linkOffOrigin > 0) {
      // A config fault, not a bad row: the worker's DASHBOARD_ORIGIN differs from the API's.
      // Logged as an error so it alerts before the emails run out of attempts.
      this.#logger.error(
        { error_code: "link_off_origin", count: linkOffOrigin },
        "Email links are not on DASHBOARD_ORIGIN; check the worker's config",
      );
    }
    return outcome;
  }

  // The first wait is the poll interval, then it doubles with each failure in a row.
  #backoffMs(failuresInARow: number): number {
    const doubled = this.#settings.pollIntervalMs * 2 ** (failuresInARow - 1);
    return Math.min(doubled, this.#settings.maxBackoffMs);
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
