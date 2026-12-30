import type {
  IListTools,
  IListToolsInput,
  IListToolsResult,
} from "../../../src/application/ports/use-cases/list-tools.use-case.port.ts";
import { CallGate } from "./call-gate.ts";

export class FakeListTools implements IListTools {
  readonly inputs: IListToolsInput[] = [];
  readonly gate = new CallGate();
  result: IListToolsResult = { tools: [], nextCursor: null };
  /** Thrown by every later call when set. */
  error: Error | null = null;

  async execute(input: IListToolsInput): Promise<IListToolsResult> {
    this.inputs.push(input);
    await this.gate.pass();
    if (this.error !== null) {
      throw this.error;
    }
    return this.result;
  }
}
