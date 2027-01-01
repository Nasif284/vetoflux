import type {
  IPublicationReport,
  IPublicationReporter,
} from "../../../../src/modules/policies/application/ports/services/publication-reporter.port.ts";

export class RecordingPublicationReporter implements IPublicationReporter {
  readonly reports: IPublicationReport[] = [];

  report(report: IPublicationReport): void {
    this.reports.push({ ...report });
  }
}
