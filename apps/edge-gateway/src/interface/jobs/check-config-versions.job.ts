import type { Logger } from "@vetoflux/logger";
import type { IRefreshWorkspaceConfig } from "../../application/ports/use-cases/refresh-workspace-config.use-case.port.ts";
import type { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { failureFields } from "../logging/failure-fields.ts";

const INTERVAL_MS = 5_000;

/** Finds the config changes whose message was lost. */
export class CheckConfigVersionsJob {
  readonly #loadedWorkspaces: () => readonly WorkspaceId[];
  readonly #refresh: IRefreshWorkspaceConfig;
  readonly #logger: Logger;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running = false;

  constructor(deps: {
    loadedWorkspaces: () => readonly WorkspaceId[];
    refresh: IRefreshWorkspaceConfig;
    logger: Logger;
  }) {
    this.#loadedWorkspaces = deps.loadedWorkspaces;
    this.#refresh = deps.refresh;
    this.#logger = deps.logger;
  }

  start(): void {
    if (this.#timer !== undefined) {
      return;
    }
    this.#timer = setInterval(() => {
      void this.#runOnce();
    }, INTERVAL_MS);
    this.#timer.unref();
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  async #runOnce(): Promise<void> {
    if (this.#running) {
      return;
    }
    this.#running = true;
    try {
      await Promise.all(this.#loadedWorkspaces().map((workspaceId) => this.#check(workspaceId)));
    } catch (error) {
      this.#logger.error(failureFields(error), "checking config versions failed");
    } finally {
      this.#running = false;
    }
  }

  async #check(workspaceId: WorkspaceId): Promise<void> {
    try {
      await this.#refresh.execute({ workspaceId, minVersion: null, onlyIfLoaded: true });
    } catch (error) {
      this.#logger.error(
        { workspace_id: workspaceId.value, ...failureFields(error) },
        "checking a config version failed",
      );
    }
  }
}
