import type {
  IToolChanges,
  IToolChangeReporter,
} from "../../../src/application/ports/services/tool-change-reporter.port.ts";

export class RecordingToolChangeReporter implements IToolChangeReporter {
  readonly reported: IToolChanges[] = [];

  report(changes: IToolChanges): void {
    this.reported.push(changes);
  }
}
