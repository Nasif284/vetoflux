import type {
  IToolChange,
  IToolChangeReporter,
} from "../../../src/application/ports/services/tool-change-reporter.port.ts";

export class RecordingToolChangeReporter implements IToolChangeReporter {
  readonly reported: IToolChange[] = [];

  report(change: IToolChange): void {
    this.reported.push(change);
  }
}
