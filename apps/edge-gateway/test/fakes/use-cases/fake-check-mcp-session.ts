import type {
  ICheckMcpSession,
  ICheckMcpSessionInput,
} from "../../../src/application/ports/use-cases/check-mcp-session.use-case.port.ts";

export class FakeCheckMcpSession implements ICheckMcpSession {
  readonly inputs: ICheckMcpSessionInput[] = [];
  /** Thrown by every later call when set. */
  error: Error | null = null;

  execute(input: ICheckMcpSessionInput): void {
    this.inputs.push(input);
    if (this.error !== null) {
      throw this.error;
    }
  }
}
