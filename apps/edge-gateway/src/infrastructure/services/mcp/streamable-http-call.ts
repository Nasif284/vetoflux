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
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { AnswerReader, type IAnswerReaderDeps } from "./answer-reader.ts";
import type { AnswerMessage } from "./mcp-answers.ts";
import { invalidResponse, requestMessage, type JsonObject } from "./mcp-messages.ts";
import type { IOutgoingRequest } from "./mcp-requests.ts";

const NOT_FOUND = 404;
const SESSION_HEADER = "mcp-session-id";
const PROTOCOL_HEADER = "mcp-protocol-version";
// The protocol allows visible ASCII only; the length limit is ours.
const SESSION_ID = /^[\x21-\x7e]{1,1024}$/;

export interface IStreamableHttpCallDeps extends IAnswerReaderDeps {
  readonly operation: IGuardedOperation;
  readonly url: URL;
  readonly maxMessageBytes: number;
}

export interface IReceivedAnswer {
  readonly message: AnswerMessage;
  /** The session id the upstream gave with this answer. */
  readonly sessionId: string | null;
}

/** One JSON-RPC request over Streamable HTTP, answered as JSON or as an event stream. */
export class StreamableHttpCall {
  readonly #deps: IStreamableHttpCallDeps;
  readonly #reader: AnswerReader;

  constructor(deps: IStreamableHttpCallDeps) {
    this.#deps = deps;
    this.#reader = new AnswerReader(deps);
  }

  /** `session` is null before the upstream has opened one. */
  async request(
    outgoing: IOutgoingRequest,
    session: IUpstreamSession | null,
  ): Promise<IReceivedAnswer> {
    const { id, method, params, progress } = outgoing;
    const response = await this.#post(requestMessage(id, method, params), session);
    this.#checkAccepted(response, session);
    const sessionId = sessionIdOf(response);
    if (contentTypeOf(response) === EVENT_STREAM_CONTENT_TYPE) {
      progress?.listener.streamStarted();
    }
    const texts = this.#textsOf(response);
    try {
      const message = await this.#reader.read(texts, outgoing, (refusal) =>
        // Security: left open, the answer to each refusal would keep one more socket.
        this.#post(refusal, session, { discardsBody: true }),
      );
      return { message, sessionId };
    } finally {
      await texts.return();
    }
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
