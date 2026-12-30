import type {
  IMcpSession,
  IUpstreamSession,
} from "../../../application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  IToolsPage,
  IUpstreamCall,
  IUpstreamConnection,
  UpstreamAnswer,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { McpMethods } from "../../../domain/enums/mcp-method.enum.ts";
import type { ProtocolVersion } from "../../../domain/enums/protocol-version.enum.ts";
import { callAnswerOf, resultOf, toolsPageOf } from "./mcp-answers.ts";
import { invalidResponse, notificationMessage } from "./mcp-messages.ts";
import { initializeRequest, toolsCallRequest, toolsListRequest } from "./mcp-requests.ts";
import { SseCall } from "./sse-call.ts";
import {
  UpstreamOperations,
  type IUpstreamConnectionDeps,
  type OperationOpener,
} from "./upstream-operations.ts";

// The revision that defines this transport; agents never see it.
const SSE_PROTOCOL_VERSION = "2024-11-05";

export interface ISseConnectionDeps extends IUpstreamConnectionDeps {
  /** The longest time to open the event stream and finish `initialize`. */
  readonly handshakeMs: number;
}

/** Opens an upstream session of its own, because an SSE session lives in one open stream. */
export class SseConnection implements IUpstreamConnection {
  readonly #deps: ISseConnectionDeps;
  readonly #operations: UpstreamOperations;
  #handshake: Promise<SseCall> | null = null;

  constructor(deps: ISseConnectionDeps) {
    this.#deps = deps;
    this.#operations = new UpstreamOperations(deps);
  }

  initialize(version: ProtocolVersion): Promise<IUpstreamSession> {
    return this.#operations.run(false, async () => {
      await this.#opened(this.#deps.shortRequests);
      return { upstreamSessionId: null, protocolVersion: version };
    });
  }

  listTools(_session: IMcpSession, cursor: string | null): Promise<IToolsPage> {
    return this.#operations.run(false, async () => {
      const sse = await this.#opened(this.#deps.shortRequests);
      return toolsPageOf(await sse.request(toolsListRequest(cursor)));
    });
  }

  prepareCall(): Promise<boolean> {
    return this.#operations.run(false, async () => {
      await this.#opened(this.#deps.calls);
      return true;
    });
  }

  async callTool(
    session: IMcpSession,
    call: IUpstreamCall,
    listener: ICallListener,
  ): Promise<UpstreamAnswer> {
    // Apart from the call, because a handshake that fails has sent no call yet.
    await this.prepareCall();
    return this.#operations.run(true, async () => {
      const sse = await this.#opened(this.#deps.calls);
      listener.streamStarted();
      return callAnswerOf(await sse.request(toolsCallRequest(session, call, listener)));
    });
  }

  cancel(): Promise<void> {
    // A new upstream session cannot name a call of another one, so there is nothing to send.
    return Promise.resolve();
  }

  close(): void {
    this.#operations.close();
  }

  #opened(transport: OperationOpener): Promise<SseCall> {
    this.#handshake ??= this.#open(transport);
    return this.#handshake;
  }

  async #open(transport: OperationOpener): Promise<SseCall> {
    const operation = this.#operations.open(transport);
    const timer = setTimeout(() => {
      operation.close();
    }, this.#deps.handshakeMs);
    try {
      const sse = await SseCall.open({ ...this.#deps, operation });
      const answer = resultOf(await sse.request(initializeRequest(SSE_PROTOCOL_VERSION)));
      if (answer["protocolVersion"] !== SSE_PROTOCOL_VERSION) {
        throw invalidResponse();
      }
      await sse.send(notificationMessage(McpMethods.INITIALIZED));
      return sse;
    } finally {
      clearTimeout(timer);
    }
  }
}
