import type { Logger } from "@vetoflux/logger";
import type {
  IToolChange,
  IToolChangeReporter,
} from "../../../application/ports/services/tool-change-reporter.port.ts";

export class LogToolChangeReporter implements IToolChangeReporter {
  readonly #logger: Logger;
  readonly #maxRemembered: number;
  readonly #reported = new Set<string>();

  constructor({ logger, maxRemembered }: { logger: Logger; maxRemembered: number }) {
    this.#logger = logger;
    this.#maxRemembered = maxRemembered;
  }

  report({ workspaceId, upstreamId, toolId, configVersion }: IToolChange): void {
    const id = JSON.stringify([workspaceId, upstreamId, toolId, configVersion]);
    if (this.#reported.has(id)) {
      return;
    }
    this.#reported.add(id);
    if (this.#reported.size > this.#maxRemembered) {
      const [oldest] = this.#reported;
      if (oldest !== undefined) {
        this.#reported.delete(oldest);
      }
    }
    this.#logger.warn(
      {
        workspace_id: workspaceId,
        upstream_id: upstreamId,
        tool_id: toolId,
        config_version: configVersion,
      },
      "an approved tool has changed upstream and is held",
    );
  }
}
