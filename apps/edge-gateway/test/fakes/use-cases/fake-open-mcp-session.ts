import type {
  IOpenedMcpSession,
  IOpenMcpSession,
  IOpenMcpSessionInput,
} from "../../../src/application/ports/use-cases/open-mcp-session.use-case.port.ts";
import { ProtocolVersions } from "../../../src/domain/enums/protocol-version.enum.ts";
import { CallGate } from "./call-gate.ts";

export class FakeOpenMcpSession implements IOpenMcpSession {
  readonly inputs: IOpenMcpSessionInput[] = [];
  readonly gate = new CallGate();
  result: IOpenedMcpSession = {
    sessionToken: "opened-session-token-marker",
    protocolVersion: ProtocolVersions.V2025_06_18,
  };
  /** Thrown by every later call when set. */
  error: Error | null = null;

  async execute(input: IOpenMcpSessionInput): Promise<IOpenedMcpSession> {
    this.inputs.push(input);
    await this.gate.pass();
    if (this.error !== null) {
      throw this.error;
    }
    return this.result;
  }
}
