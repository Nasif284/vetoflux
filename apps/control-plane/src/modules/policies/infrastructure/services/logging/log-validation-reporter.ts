import type { Logger } from "@vetoflux/logger";
import type {
  IValidationReport,
  IValidationReporter,
} from "../../../application/ports/services/validation-reporter.port.ts";

const MESSAGE = "policy validation finished";

export class LogValidationReporter implements IValidationReporter {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  report(report: IValidationReport): void {
    const fields = {
      request_id: report.requestId,
      workspace_id: report.workspaceId,
      version_no: report.versionNo,
      rule_count: report.ruleCount,
      problem_count: report.problemCount,
      duration_ms: report.durationMs,
      result: report.errorCode ?? "ok",
    };
    if (report.answerProblem === null) {
      this.#logger.info(fields, MESSAGE);
      return;
    }
    // Security: a policy engine that answers oddly may be broken or fake, so someone must look.
    this.#logger.error({ ...fields, answer_problem: report.answerProblem }, MESSAGE);
  }
}
