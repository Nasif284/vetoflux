import type {
  IMcpSession,
  IUpstreamSession,
} from "../../../application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  IToolsPage,
  IUpstreamCall,
  IUpstreamConnection,
  McpRequestId,
  UpstreamAnswer,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { McpMethods } from "../../../domain/enums/mcp-method.enum.ts";
import type { ProtocolVersion } from "../../../domain/enums/protocol-version.enum.ts";
import { ProtocolNegotiation } from "../../../domain/services/protocol-negotiation.ts";
import { callAnswerOf, resultOf, toolsPageOf } from "./mcp-answers.ts";
import { invalidResponse, notificationMessage } from "./mcp-messages.ts";
import { initializeRequest, toolsCallRequest, toolsListRequest } from "./mcp-requests.ts";
import { StreamableHttpCall } from "./streamable-http-call.ts";
import { upstreamIdOf } from "./upstream-ids.ts";
import {
  UpstreamOperations,
  type IUpstreamConnectionDeps,
  type OperationOpener,
} from "./upstream-operations.ts";

export class StreamableHttpConnection implements IUpstreamConnection {
  readonly #deps: IUpstreamConnectionDeps;
  readonly #operations: UpstreamOperations;
  #shortRequests: StreamableHttpCall | null = null;

  constructor(deps: IUpstreamConnectionDeps) {
    this.#deps = deps;
    this.#operations = new UpstreamOperations(deps);
  }

  initialize(version: ProtocolVersion): Promise<IUpstreamSession> {
    return this.#operations.run(false, async () => {
      const call = this.#shortRequestCall();
      const { message, sessionId } = await call.request(initializeRequest(version), null);
      const answered = resultOf(message)["protocolVersion"];
      const protocolVersion =
        typeof answered === "string" ? ProtocolNegotiation.supported(answered) : null;
      if (protocolVersion === null) {
        throw invalidResponse();
      }
      const session = { upstreamSessionId: sessionId, protocolVersion };
      await call.notify(notificationMessage(McpMethods.INITIALIZED), session);
      return session;
    });
  }

  listTools(session: IMcpSession, cursor: string | null): Promise<IToolsPage> {
    return this.#operations.run(false, async () => {
      const { message } = await this.#shortRequestCall().request(toolsListRequest(cursor), session);
      return toolsPageOf(message);
    });
  }

  prepareCall(): Promise<boolean> {
    return Promise.resolve(false);
  }

  callTool(
    session: IMcpSession,
    call: IUpstreamCall,
    listener: ICallListener,
  ): Promise<UpstreamAnswer> {
    return this.#operations.run(true, async () => {
      const { message } = await this.#open(this.#deps.calls).request(
        toolsCallRequest(session, call, listener),
        session,
      );
      return callAnswerOf(message);
    });
  }

  cancel(session: IMcpSession, requestId: McpRequestId): Promise<void> {
    return this.#operations.run(false, async () => {
      const cancellation = notificationMessage(McpMethods.CANCELLED, {
        requestId: upstreamIdOf(session, requestId),
      });
      await this.#shortRequestCall().notify(cancellation, session);
    });
  }

  close(): void {
    this.#operations.close();
  }

  // One operation for all of them, so the pages of a list share one time limit.
  #shortRequestCall(): StreamableHttpCall {
    this.#shortRequests ??= this.#open(this.#deps.shortRequests);
    return this.#shortRequests;
  }

  #open(transport: OperationOpener): StreamableHttpCall {
    return new StreamableHttpCall({ ...this.#deps, operation: this.#operations.open(transport) });
  }
}
