import type { Logger } from "@vetoflux/logger";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type {
  FailedPublish,
  PublishedConfig,
  PublishPendingConfig,
  PublishPendingConfigResult,
} from "../../application/ports/use-cases/publish-pending-config.use-case.port.ts";
import { PublicationErrors } from "../../domain/enums/publication-error.enum.ts";

export interface PublishPendingConfigJobSettings {
  /** Also the first wait after a failure. */
  pollIntervalMs: number;
  maxBackoffMs: number;
}

interface WorkspaceBackoff {
  workspaceId: WorkspaceId;
  failures: number;
  retryAt: number;
}

type RunOutcome = "handled" | "nothing-due" | "unavailable";

export class PublishPendingConfigJob {
  readonly #publishPendingConfig: Pick<PublishPendingConfig, "execute">;
  readonly #logger: Logger;
  readonly #settings: PublishPendingConfigJobSettings;
  readonly #backoffs = new Map<string, WorkspaceBackoff>();
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    publishPendingConfig: Pick<PublishPendingConfig, "execute">;
    logger: Logger;
    settings: PublishPendingConfigJobSettings;
  }) {
    this.#publishPendingConfig = deps.publishPendingConfig;
    this.#logger = deps.logger;
    this.#settings = deps.settings;
  }

  start(): void {
    if (this.#loop !== null) {
      throw new Error("PublishPendingConfigJob is already started.");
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
      const outcome = await this.#runOnce();
      if (outcome === "unavailable") {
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

  async #runOnce(): Promise<RunOutcome> {
    const waiting = this.#stillWaiting();
    let result: PublishPendingConfigResult;
    try {
      result = await this.#publishPendingConfig.execute({ skip: waiting });
    } catch (error) {
      this.#logger.error({ error_code: errorCodeOf(error) }, "Config publish run failed");
      return "unavailable";
    }
    switch (result.outcome) {
      case "nothing_due":
        return "nothing-due";
      case "failed":
        return this.#onFailed(result);
      case "published":
        this.#onPublished(result);
        break;
      case "already_published":
        this.#logger.info(fieldsOf(result), "Config was already published; publication finished");
        break;
      case "store_ahead":
        this.#logger.error(
          { ...fieldsOf(result), reason: PublicationErrors.REDIS_AHEAD },
          "Redis holds a newer config version than Postgres; nothing was published",
        );
        break;
    }
    this.#backoffs.delete(result.workspaceId.value);
    return "handled";
  }

  #onPublished(result: PublishedConfig): void {
    this.#logger.info(fieldsOf(result), "Config published");
    if (result.unavailableUpstreamIds.length > 0) {
      this.#logger.error(
        { ...fieldsOf(result), upstream_ids: result.unavailableUpstreamIds },
        "Upstream credentials could not be sealed; the gateway blocks calls to these upstreams",
      );
    }
    if (result.previousBundleKept) {
      this.#logger.warn(fieldsOf(result), "The replaced config bundle got no expiry");
    }
  }

  #onFailed({ workspaceId, reason, error }: FailedPublish): RunOutcome {
    this.#logger.error(
      { workspace_id: workspaceId.value, reason, error_code: errorCodeOf(error) },
      "Config publish failed; it will be tried again",
    );
    if (reason === PublicationErrors.REDIS_UNAVAILABLE) {
      return "unavailable";
    }
    const failures = (this.#backoffs.get(workspaceId.value)?.failures ?? 0) + 1;
    const retryAt = performance.now() + this.#backoffMs(failures);
    this.#backoffs.set(workspaceId.value, { workspaceId, failures, retryAt });
    return "handled";
  }

  #stillWaiting(): WorkspaceId[] {
    const now = performance.now();
    return [...this.#backoffs.values()]
      .filter((backoff) => backoff.retryAt > now)
      .map((backoff) => backoff.workspaceId);
  }

  #backoffMs(failures: number): number {
    const doubled = this.#settings.pollIntervalMs * 2 ** (failures - 1);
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

function fieldsOf(
  result: Exclude<PublishPendingConfigResult, { outcome: "nothing_due" | "failed" }>,
): {
  workspace_id: string;
  config_version: string;
} {
  return {
    workspace_id: result.workspaceId.value,
    config_version: result.version.toString(),
  };
}
