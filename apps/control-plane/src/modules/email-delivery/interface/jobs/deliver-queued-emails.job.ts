import type { Logger } from "@vetoflux/logger";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type { IDeliverQueuedEmails } from "../../application/ports/use-cases/deliver-queued-emails.use-case.port.ts";
import { EmailFailureCategories } from "../../domain/enums/email-failure-category.enum.ts";

export interface IDeliverQueuedEmailsJobSettings {
  batchSize: number;
  pollIntervalMs: number;
  maxBackoffMs: number;
}

export class DeliverQueuedEmailsJob {
  readonly #deliverQueuedEmails: Pick<IDeliverQueuedEmails, "execute">;
  readonly #logger: Logger;
  readonly #settings: IDeliverQueuedEmailsJobSettings;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    deliverQueuedEmails: Pick<IDeliverQueuedEmails, "execute">;
    logger: Logger;
    settings: IDeliverQueuedEmailsJobSettings;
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
        this.#logger.error({ error_code: errorCodeOf(error) }, "Email batch failed");
        outcome = "failed";
        break;
      }
    }
    if (totals.sent + totals.retried + totals.failed > 0) {
      this.#logger.info(totals, "Email batch delivered");
    }
    if (linkOffOrigin > 0) {
      this.#logger.error(
        { error_code: EmailFailureCategories.LINK_OFF_ORIGIN, count: linkOffOrigin },
        "Email links are not on DASHBOARD_ORIGIN; check the worker's config",
      );
    }
    return outcome;
  }

  #backoffMs(failuresInARow: number): number {
    const doubled = this.#settings.pollIntervalMs * 2 ** (failuresInARow - 1);
    return Math.min(doubled, this.#settings.maxBackoffMs);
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
