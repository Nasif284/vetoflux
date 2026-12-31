import type { Logger } from "@vetoflux/logger";
import type { IRefreshWorkspaceConfig } from "../../application/ports/use-cases/refresh-workspace-config.use-case.port.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { failureFields } from "../logging/failure-fields.ts";

const CHANNEL = "cfg:v1:changed";
const MAX_MESSAGE_CHARS = 1_024;
const RETRY_MS = 1_000;

/** The part of a Redis connection the subscriber needs; `main` passes the real one. */
export interface ISubscriberConnection {
  on(event: "ready", listener: () => void): unknown;
  on(event: "message", listener: (channel: string, message: string) => void): unknown;
  subscribe(channel: string): Promise<unknown>;
}

interface IConfigChange {
  readonly workspaceId: WorkspaceId;
  readonly version: ConfigVersion;
}

export class ConfigChangedSubscriber {
  readonly #connection: ISubscriberConnection;
  readonly #refresh: IRefreshWorkspaceConfig;
  readonly #logger: Logger;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;

  constructor(deps: {
    connection: ISubscriberConnection;
    refresh: IRefreshWorkspaceConfig;
    logger: Logger;
  }) {
    this.#connection = deps.connection;
    this.#refresh = deps.refresh;
    this.#logger = deps.logger;
  }

  /** Call before the connection connects: it subscribes each time the connection is ready. */
  start(): void {
    this.#connection.on("ready", () => {
      void this.#subscribe();
    });
    this.#connection.on("message", (channel, message) => {
      if (channel === CHANNEL && !this.#stopped) {
        void this.#handle(message);
      }
    });
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retry);
  }

  async #subscribe(): Promise<void> {
    if (this.#stopped) {
      return;
    }
    clearTimeout(this.#retry);
    try {
      await this.#connection.subscribe(CHANNEL);
    } catch (error) {
      // Security: only the message, because ioredis errors carry the command's arguments.
      const reason = error instanceof Error ? error.message : "unknown";
      this.#logger.error({ reason }, "subscribing to config changes failed");
      this.#retryLater();
    }
  }

  #retryLater(): void {
    if (this.#stopped) {
      return;
    }
    clearTimeout(this.#retry);
    this.#retry = setTimeout(() => {
      void this.#subscribe();
    }, RETRY_MS);
    this.#retry.unref();
  }

  async #handle(message: string): Promise<void> {
    const change = parseChange(message);
    if (change === null) {
      this.#logger.warn("ignored a malformed config change message");
      return;
    }
    const { workspaceId, version } = change;
    try {
      await this.#refresh.execute({ workspaceId, minVersion: version, onlyIfLoaded: true });
    } catch (error) {
      this.#logger.error(
        {
          workspace_id: workspaceId.value,
          config_version: version.toString(),
          ...failureFields(error),
        },
        "loading a changed config failed",
      );
    }
  }
}

function parseChange(message: string): IConfigChange | null {
  if (message.length > MAX_MESSAGE_CHARS) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(message);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const { workspace_id: workspaceId, config_version: version } = parsed as Record<
      string,
      unknown
    >;
    if (typeof workspaceId !== "string" || typeof version !== "string") {
      return null;
    }
    return { workspaceId: WorkspaceId.create(workspaceId), version: ConfigVersion.parse(version) };
  } catch {
    return null;
  }
}
