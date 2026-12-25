import type { Logger } from "@vetoflux/logger";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type {
  ReconcilePublishedConfig,
  ReconcilePublishedConfigResult,
} from "../../application/ports/use-cases/reconcile-published-config.use-case.port.ts";

export interface ReconcilePublishedConfigJobSettings {
  intervalMs: number;
}

export class ReconcilePublishedConfigJob {
  readonly #reconcilePublishedConfig: Pick<ReconcilePublishedConfig, "execute">;
  readonly #logger: Logger;
  readonly #settings: ReconcilePublishedConfigJobSettings;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    reconcilePublishedConfig: Pick<ReconcilePublishedConfig, "execute">;
    logger: Logger;
    settings: ReconcilePublishedConfigJobSettings;
  }) {
    this.#reconcilePublishedConfig = deps.reconcilePublishedConfig;
    this.#logger = deps.logger;
    this.#settings = deps.settings;
  }

  start(): void {
    if (this.#loop !== null) {
      throw new Error("ReconcilePublishedConfigJob is already started.");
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
    let result: ReconcilePublishedConfigResult;
    try {
      result = await this.#reconcilePublishedConfig.execute();
    } catch (error) {
      this.#logger.error({ error_code: errorCodeOf(error) }, "Config reconcile run failed");
      return;
    }
    if (result.failed > 0) {
      this.#logger.error({ ...result }, "Some workspaces' published config could not be checked");
    } else if (result.requested > 0) {
      this.#logger.info({ ...result }, "Redis lost published config; publishing it again");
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
