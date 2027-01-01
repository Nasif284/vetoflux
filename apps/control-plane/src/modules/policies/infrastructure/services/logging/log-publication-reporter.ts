import type { Logger } from "@vetoflux/logger";
import type {
  IPublicationReport,
  IPublicationReporter,
} from "../../../application/ports/services/publication-reporter.port.ts";

export class LogPublicationReporter implements IPublicationReporter {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  report(report: IPublicationReport): void {
    this.#logger.info(
      {
        request_id: report.requestId,
        workspace_id: report.workspaceId,
        version_no: report.versionNo,
        rule_count: report.ruleCount,
        duration_ms: report.durationMs,
        result: report.errorCode ?? "ok",
      },
      "policy publish finished",
    );
  }
}
