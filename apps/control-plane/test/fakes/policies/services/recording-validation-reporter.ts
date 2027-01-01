import type {
  IValidationReport,
  IValidationReporter,
} from "../../../../src/modules/policies/application/ports/services/validation-reporter.port.ts";

export class RecordingValidationReporter implements IValidationReporter {
  readonly reports: IValidationReport[] = [];

  report(report: IValidationReport): void {
    this.reports.push({ ...report });
  }
}
