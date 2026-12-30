import type { GuardedHttpsTransport, IGuardedOperation } from "@vetoflux/mcp-transport";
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
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { ProtocolNegotiation } from "../../../domain/services/protocol-negotiation.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { invalidResponse, notificationMessage, type JsonObject } from "./mcp-messages.ts";
import { StreamableHttpCall, type IOutgoingRequest } from "./streamable-http-call.ts";
import { toUpstreamError } from "./upstream-failure.ts";
import { newGatewayRequestId, newProgressToken, upstreamIdOf } from "./upstream-ids.ts";

const CLIENT_INFO = { name: "vetoflux-gateway", version: "1" };
// The most tools the control plane accepts from one upstream.
const MAX_TOOLS_PER_PAGE = 1_000;
const MAX_CURSOR_BYTES = 1024;
const INTERNAL_ERROR = -32603;
const FIRST_RESERVED_CODE = -32099;
const LAST_RESERVED_CODE = -32000;

type OperationOpener = Pick<GuardedHttpsTransport, "open">;

export interface IStreamableHttpConnectionDeps {
  /** For everything but a tool call. */
  readonly shortRequests: OperationOpener;
  readonly calls: OperationOpener;
  readonly url: URL;
  readonly credential: UpstreamCredential | null;
  readonly signal: AbortSignal;
  readonly maxMessageBytes: number;
  readonly maxServerRequests: number;
}

export class StreamableHttpConnection implements IUpstreamConnection {
  readonly #deps: IStreamableHttpConnectionDeps;
  readonly #operations = new Set<IGuardedOperation>();
  #shortRequests: StreamableHttpCall | null = null;
  #isClosed = false;

  constructor(deps: IStreamableHttpConnectionDeps) {
    this.#deps = deps;
  }

  initialize(version: ProtocolVersion): Promise<IUpstreamSession> {
    return this.#run(false, async () => {
      const call = this.#shortRequestCall();
      const { message, sessionId } = await call.request({
        id: newGatewayRequestId(),
        method: McpMethods.INITIALIZE,
        params: { protocolVersion: version, capabilities: {}, clientInfo: CLIENT_INFO },
        session: null,
      });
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
    return this.#run(false, async () => {
      const { message } = await this.#shortRequestCall().request({
        id: newGatewayRequestId(),
        method: McpMethods.TOOLS_LIST,
        params: cursor === null ? {} : { cursor },
        session,
      });
      const { tools, nextCursor } = resultOf(message);
      if (!Array.isArray(tools) || tools.length > MAX_TOOLS_PER_PAGE) {
        throw invalidResponse();
      }
      return { tools, nextCursor: checkedCursor(nextCursor) };
    });
  }

  callTool(
    session: IMcpSession,
    call: IUpstreamCall,
    listener: ICallListener,
  ): Promise<UpstreamAnswer> {
    return this.#run(true, async () => {
      const { message } = await this.#open(this.#deps.calls).request(
        toolsCallRequest(session, call, listener),
      );
      if (message.kind === "result") {
        return { kind: "result", result: message.result };
      }
      return { kind: "error", code: ownCode(message.code), message: message.message };
    });
  }

  cancel(session: IMcpSession, requestId: McpRequestId): Promise<void> {
    return this.#run(false, async () => {
      const cancellation = notificationMessage(McpMethods.CANCELLED, {
        requestId: upstreamIdOf(session, requestId),
      });
      await this.#shortRequestCall().notify(cancellation, session);
    });
  }

  close(): void {
    this.#isClosed = true;
    for (const operation of this.#operations) {
      operation.close();
    }
  }

  async #run<Result>(isCall: boolean, work: () => Promise<Result>): Promise<Result> {
    if (this.#isClosed) {
      throw EdgeGatewayErrors.upstreamUnreachable();
    }
    try {
      return await work();
    } catch (error) {
      throw toUpstreamError(error, { isCall });
    }
  }

  // One operation for all of them, so the pages of a list share one time limit.
  #shortRequestCall(): StreamableHttpCall {
    this.#shortRequests ??= this.#open(this.#deps.shortRequests);
    return this.#shortRequests;
  }

  #open(transport: OperationOpener): StreamableHttpCall {
    const { url, credential, signal, maxMessageBytes, maxServerRequests } = this.#deps;
    const operation = transport.open({
      origin: url.origin,
      credentialHeaders: credential?.revealHeader() ?? {},
      signal,
    });
    this.#operations.add(operation);
    return new StreamableHttpCall({
      operation,
      url,
      credential,
      maxMessageBytes,
      maxServerRequests,
    });
  }
}

function toolsCallRequest(
  session: IMcpSession,
  { requestId, name, arguments: toolArguments, progressToken }: IUpstreamCall,
  listener: ICallListener,
): IOutgoingRequest {
  const upstreamToken = progressToken === null ? null : newProgressToken();
  return {
    id: upstreamIdOf(session, requestId),
    method: McpMethods.TOOLS_CALL,
    params: {
      name,
      ...(toolArguments === null ? {} : { arguments: toolArguments }),
      ...(upstreamToken === null ? {} : { _meta: { progressToken: upstreamToken } }),
    },
    session,
    progress: { token: upstreamToken, listener },
  };
}

function resultOf(message: { kind: "result"; result: JsonObject } | { kind: "error" }): JsonObject {
  if (message.kind === "error") {
    throw invalidResponse();
  }
  return message.result;
}

function checkedCursor(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  // Counted in bytes, because a sealed cursor over the agent's limit could never come back.
  if (typeof value !== "string" || value === "" || Buffer.byteLength(value) > MAX_CURSOR_BYTES) {
    throw invalidResponse();
  }
  return value;
}

// Security: this range holds Vetoflux's own decision codes, so an upstream cannot fake a decision.
function ownCode(code: number): number {
  return code >= FIRST_RESERVED_CODE && code <= LAST_RESERVED_CODE ? INTERNAL_ERROR : code;
}
