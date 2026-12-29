import type {
  ListToolsResult,
  IMcpTarget,
  IUpstreamMcpClient,
} from "../../../../src/modules/upstreams/application/ports/services/upstream-mcp-client.port.ts";
import type { UpstreamSyncFailure } from "../../../../src/modules/upstreams/domain/enums/upstream-sync-failure.enum.ts";
import type { UpstreamCredential } from "../../../../src/modules/upstreams/domain/value-objects/upstream-credential.value-object.ts";

export const SCRIPTED_DURATION_MS = 42;

export class ScriptedMcpClient implements IUpstreamMcpClient {
  readonly calls: { target: IMcpTarget; credential: UpstreamCredential | null }[] = [];
  readonly calledWhileTransactionOpen: boolean[] = [];
  readonly #results: ListToolsResult[] = [];
  #isTransactionOpen: () => boolean = () => false;
  #duringCall: (() => Promise<void>) | null = null;

  willList(tools: readonly unknown[]): void {
    this.#results.push({ outcome: "listed", tools, durationMs: SCRIPTED_DURATION_MS });
  }

  willFail(failure: UpstreamSyncFailure): void {
    this.#results.push({ outcome: "failed", failure });
  }

  watchTransaction(isOpen: () => boolean): void {
    this.#isTransactionOpen = isOpen;
  }

  duringNextCall(action: () => Promise<void>): void {
    this.#duringCall = action;
  }

  async listTools(
    target: IMcpTarget,
    credential: UpstreamCredential | null,
  ): Promise<ListToolsResult> {
    this.calls.push({ target, credential });
    this.calledWhileTransactionOpen.push(this.#isTransactionOpen());
    const action = this.#duringCall;
    this.#duringCall = null;
    if (action !== null) {
      await action();
    }
    const result = this.#results.shift();
    if (result === undefined) {
      throw new Error("The MCP client was called with no scripted answer left");
    }
    return result;
  }
}
