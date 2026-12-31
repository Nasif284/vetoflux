import type {
  ICallProgress,
  UpstreamAnswer,
} from "../../../src/application/ports/services/upstream-mcp.port.ts";
import type {
  ICallTool,
  ICallToolInput,
} from "../../../src/application/ports/use-cases/call-tool.use-case.port.ts";
import { CallGate } from "./call-gate.ts";

export class FakeCallTool implements ICallTool {
  readonly inputs: ICallToolInput[] = [];
  readonly gate = new CallGate();
  answer: UpstreamAnswer = { kind: "result", result: { content: [] } };
  /** Thrown by every later call when set, after the stream events. */
  error: Error | null = null;
  /** Makes each call answer as an upstream event stream does. */
  streams = false;
  /** Reported after the stream starts and before the gate. */
  progress: readonly ICallProgress[] = [];

  async execute(input: ICallToolInput): Promise<UpstreamAnswer> {
    this.inputs.push(input);
    if (this.streams) {
      input.listener.streamStarted();
      this.progress.forEach((progress) => {
        input.listener.progressed(progress);
      });
    }
    await this.gate.pass();
    if (this.error !== null) {
      throw this.error;
    }
    return this.answer;
  }
}
