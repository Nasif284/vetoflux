import type {
  ICancelCall,
  ICancelCallInput,
} from "../../../src/application/ports/use-cases/cancel-call.use-case.port.ts";
import { CallGate } from "./call-gate.ts";

export class FakeCancelCall implements ICancelCall {
  readonly inputs: ICancelCallInput[] = [];
  readonly gate = new CallGate();
  /** Thrown by every later call when set. */
  error: Error | null = null;

  async execute(input: ICancelCallInput): Promise<void> {
    this.inputs.push(input);
    await this.gate.pass();
    if (this.error !== null) {
      throw this.error;
    }
  }
}
