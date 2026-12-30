import {
  checkStatus,
  contentTypeOf,
  EVENT_STREAM_CONTENT_TYPE,
  JSON_CONTENT_TYPE,
  readServerSentEvents,
  readText,
  TransportFailures,
  UpstreamRequestError,
  type IGuardedOperation,
  type IGuardedRequest,
  type IGuardedResponse,
} from "@vetoflux/mcp-transport";
import type { IUpstreamSession } from "../../../application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  McpRequestId,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import {
  invalidResponse,
  methodNotFoundMessage,
  readMessages,
  requestMessage,
  type IncomingMessage,
  type JsonObject,
} from "./mcp-messages.ts";

const NOT_FOUND = 404;
const SESSION_HEADER = "mcp-session-id";
const PROTOCOL_HEADER = "mcp-protocol-version";
const PROGRESS_METHOD = "notifications/progress";
// The protocol allows visible ASCII only; the length limit is ours.
const SESSION_ID = /^[\x21-\x7e]{1,1024}$/;

export interface IStreamableHttpCallDeps {
  readonly operation: IGuardedOperation;
  readonly url: URL;
  readonly credential: UpstreamCredential | null;
  readonly maxMessageBytes: number;
  readonly maxServerRequests: number;
}

export interface IOutgoingRequest {
  readonly id: string;
  readonly method: string;
  readonly params: JsonObject;
  /** Null before the upstream has opened a session. */
  readonly session: IUpstreamSession | null;
  readonly progress?: { readonly token: string | null; readonly listener: ICallListener };
}

export interface IReceivedAnswer {
  readonly message: Extract<IncomingMessage, { kind: "result" | "error" }>;
  /** The session id the upstream gave with this answer. */
  readonly sessionId: string | null;
}

/** One JSON-RPC request over Streamable HTTP, answered as JSON or as an event stream. */
export class StreamableHttpCall {
  readonly #deps: IStreamableHttpCallDeps;
  #serverRequests = 0;

  constructor(deps: IStreamableHttpCallDeps) {
    this.#deps = deps;
  }

  async request(outgoing: IOutgoingRequest): Promise<IReceivedAnswer> {
    const { id, method, params, session, progress } = outgoing;
    const response = await this.#post(requestMessage(id, method, params), session);
    this.#checkAccepted(response, session);
    const sessionId = sessionIdOf(response);
    if (contentTypeOf(response) === EVENT_STREAM_CONTENT_TYPE) {
      progress?.listener.streamStarted();
    }
    for await (const text of this.#textsOf(response)) {
      for (const message of readMessages(text, this.#deps.credential)) {
        if (message.kind === "request") {
          await this.#refuse(message.id, session);
        } else if (message.kind === "notification") {
          passOnProgress(message, progress);
        } else if (message.id === id) {
          return { message, sessionId };
        } else {
          throw invalidResponse();
        }
      }
    }
    throw new UpstreamRequestError(TransportFailures.UNREACHABLE);
  }

  /** Sends a message that has no answer to read. */
  async notify(message: JsonObject, session: IUpstreamSession): Promise<void> {
    this.#checkAccepted(await this.#post(message, session, { discardsBody: true }), session);
  }

  /** Throws unless the upstream accepts the message. */
  #checkAccepted(response: IGuardedResponse, session: IUpstreamSession | null): void {
    if (response.status === NOT_FOUND && session !== null && session.upstreamSessionId !== null) {
      throw EdgeGatewayErrors.sessionNotFound();
    }
    checkStatus(response);
  }

  // Security: every header is written here; none comes from the agent's request.
  #post(
    message: JsonObject,
    session: IUpstreamSession | null,
    options: Pick<IGuardedRequest, "discardsBody"> = {},
  ): Promise<IGuardedResponse> {
    return this.#deps.operation.request({
      ...options,
      method: "POST",
      url: this.#deps.url,
      headers: {
        ...sessionHeaders(session),
        accept: `${JSON_CONTENT_TYPE}, ${EVENT_STREAM_CONTENT_TYPE}`,
        "content-type": JSON_CONTENT_TYPE,
      },
      body: JSON.stringify(message),
    });
  }

  // Security: an upstream may not ask the agent for anything, such as a model call or a file.
  async #refuse(id: McpRequestId, session: IUpstreamSession | null): Promise<void> {
    this.#serverRequests += 1;
    if (this.#serverRequests > this.#deps.maxServerRequests) {
      throw invalidResponse();
    }
    // Security: left open, the answer to each refusal would keep one more socket.
    await this.#post(methodNotFoundMessage(id), session, { discardsBody: true });
  }

  async *#textsOf(response: IGuardedResponse): AsyncGenerator<string, void, undefined> {
    const { maxMessageBytes } = this.#deps;
    switch (contentTypeOf(response)) {
      case JSON_CONTENT_TYPE:
        yield await readText({ ...response, body: upTo(maxMessageBytes, response.body) });
        break;
      case EVENT_STREAM_CONTENT_TYPE:
        for await (const { event, data } of readServerSentEvents(response.body, maxMessageBytes)) {
          if (event === "message") {
            yield data;
          }
        }
        break;
      default:
        throw invalidResponse();
    }
  }
}

function sessionHeaders(session: IUpstreamSession | null): Record<string, string> {
  if (session === null) {
    return {};
  }
  const { upstreamSessionId, protocolVersion } = session;
  return {
    [PROTOCOL_HEADER]: protocolVersion,
    ...(upstreamSessionId === null ? {} : { [SESSION_HEADER]: upstreamSessionId }),
  };
}

function sessionIdOf({ headers }: IGuardedResponse): string | null {
  const sessionId = headers[SESSION_HEADER];
  if (sessionId === undefined) {
    return null;
  }
  if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) {
    throw invalidResponse();
  }
  return sessionId;
}

// Security: only the numbers are passed on; progress text would get past a scan of the answer.
function passOnProgress(
  { method, params }: Extract<IncomingMessage, { kind: "notification" }>,
  expected: IOutgoingRequest["progress"],
): void {
  if (method !== PROGRESS_METHOD || expected === undefined || expected.token === null) {
    return;
  }
  const { progressToken, progress, total } = params;
  if (progressToken === expected.token && isFiniteNumber(progress)) {
    expected.listener.progressed({ progress, total: isFiniteNumber(total) ? total : null });
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

async function* upTo(
  maxBytes: number,
  body: AsyncIterable<Uint8Array>,
): AsyncGenerator<Uint8Array, void, undefined> {
  let bytes = 0;
  for await (const chunk of body) {
    bytes += chunk.length;
    if (bytes > maxBytes) {
      throw new UpstreamRequestError(TransportFailures.TOO_LARGE);
    }
    yield chunk;
  }
}
