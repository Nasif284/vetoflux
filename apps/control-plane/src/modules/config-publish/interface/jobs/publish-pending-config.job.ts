import type { Logger } from "@vetoflux/logger";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type {
  IApplyPendingRevocations,
  IApplyPendingRevocationsResult,
} from "../../application/ports/use-cases/apply-pending-revocations.use-case.port.ts";
import type {
  IFailedPublish,
  IPublishedConfig,
  IPublishPendingConfig,
  PublishPendingConfigResult,
} from "../../application/ports/use-cases/publish-pending-config.use-case.port.ts";
import { PublicationErrors } from "../../domain/enums/publication-error.enum.ts";

export interface IPublishPendingConfigJobSettings {
  /** Also the first wait after a failure. */
  pollIntervalMs: number;
  /** The longest pause of the whole loop, while Postgres or Redis is unreachable. */
  maxBackoffMs: number;
  /** The longest wait of one failing workspace. */
  maxWorkspaceBackoffMs: number;
}

const SLOW_PENDING_MS = 10_000;
const SLOW_LOG_INTERVAL_MS = 30_000;

interface IWorkspaceBackoff {
  workspaceId: WorkspaceId;
  failures: number;
  retryAt: number;
}

type RunOutcome = "handled" | "nothing-due" | "unavailable";

export class PublishPendingConfigJob {
  readonly #applyPendingRevocations: Pick<IApplyPendingRevocations, "execute">;
  readonly #publishPendingConfig: Pick<IPublishPendingConfig, "execute">;
  readonly #logger: Logger;
  readonly #settings: IPublishPendingConfigJobSettings;
  readonly #backoffs = new Map<string, IWorkspaceBackoff>();
  #failuresInARow = 0;
  #slowLoggedAt = Number.NEGATIVE_INFINITY;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    applyPendingRevocations: Pick<IApplyPendingRevocations, "execute">;
    publishPendingConfig: Pick<IPublishPendingConfig, "execute">;
    logger: Logger;
    settings: IPublishPendingConfigJobSettings;
  }) {
    this.#applyPendingRevocations = deps.applyPendingRevocations;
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
    while (this.#running) {
      const outcome = await this.#runOnce();
      if (outcome === "unavailable") {
        this.#failuresInARow += 1;
        await this.#sleep(this.#pauseMs());
        continue;
      }
      this.#failuresInARow = 0;
      if (outcome === "nothing-due") {
        await this.#sleep(this.#settings.pollIntervalMs);
      }
    }
  }

  async #runOnce(): Promise<RunOutcome> {
    let result: PublishPendingConfigResult;
    try {
      // Security: every workspace's revocations go before any publish, which can be slow or fail.
      this.#reportWaiting(await this.#applyPendingRevocations.execute());
      if (!this.#running) {
        return "handled";
      }
      result = await this.#publishPendingConfig.execute({ skip: this.#stillWaiting() });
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
          "Redis holds a newer config version than Postgres; a higher version was requested",
        );
        break;
    }
    this.#backoffs.delete(result.workspaceId.value);
    return "handled";
  }

  #onPublished(result: IPublishedConfig): void {
    this.#logger.info({ ...fieldsOf(result), waited_ms: result.waitedMs }, "Config published");
    if (result.unavailableUpstreamIds.length > 0) {
      this.#logger.error(
        { ...fieldsOf(result), upstream_ids: result.unavailableUpstreamIds },
        "Upstream credentials could not be sealed; the gateway blocks calls to these upstreams",
      );
    }
  }

  #reportWaiting({ pending, oldestPendingMs, failed }: IApplyPendingRevocationsResult): void {
    if (failed > 0) {
      this.#logger.error({ failed }, "Some workspaces' revoked keys could not be removed yet");
    }
    const now = performance.now();
    if (
      oldestPendingMs === null ||
      oldestPendingMs <= SLOW_PENDING_MS ||
      now - this.#slowLoggedAt < SLOW_LOG_INTERVAL_MS
    ) {
      return;
    }
    this.#slowLoggedAt = now;
    this.#logger.error(
      { pending, oldest_pending_age_ms: oldestPendingMs },
      "Config changes are waiting too long to be published",
    );
  }

  #onFailed({ workspaceId, reason, error, waitedMs, storeReachable }: IFailedPublish): RunOutcome {
    this.#logger.error(
      {
        workspace_id: workspaceId.value,
        reason,
        error_code: errorCodeOf(error),
        waited_ms: waitedMs,
      },
      "Config publish failed; it will be tried again",
    );
    const earlier = this.#backoffs.get(workspaceId.value)?.failures ?? 0;
    // An outage is not this workspace's failure, but others go first once it is over.
    const failures = storeReachable ? earlier + 1 : earlier;
    const waitMs = storeReachable
      ? this.#doubled(failures, this.#settings.maxWorkspaceBackoffMs)
      : this.#doubled(this.#failuresInARow + 2, this.#settings.maxBackoffMs);
    this.#backoffs.set(workspaceId.value, {
      workspaceId,
      failures,
      retryAt: performance.now() + waitMs,
    });
    return storeReachable ? "handled" : "unavailable";
  }

  #stillWaiting(): WorkspaceId[] {
    const now = performance.now();
    return [...this.#backoffs.values()]
      .filter((backoff) => backoff.retryAt > now)
      .map((backoff) => backoff.workspaceId);
  }

  #pauseMs(): number {
    return this.#doubled(this.#failuresInARow, this.#settings.maxBackoffMs);
  }

  #doubled(failures: number, maxMs: number): number {
    return Math.min(this.#settings.pollIntervalMs * 2 ** (failures - 1), maxMs);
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
