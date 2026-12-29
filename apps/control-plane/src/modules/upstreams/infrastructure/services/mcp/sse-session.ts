import { isHttpsOn, type IGuardedOperation } from "../http/guarded-https-transport.ts";
import { JsonRpcExchange } from "./json-rpc-exchange.ts";
import {
  invalidResponse,
  notificationMessage,
  type JsonObject,
  type OutgoingMessage,
} from "./json-rpc-messages.ts";
import {
  checkStatus,
  contentTypeOf,
  EVENT_STREAM_CONTENT_TYPE,
  JSON_CONTENT_TYPE,
} from "./mcp-responses.ts";
import type { IMcpSession } from "./mcp-session.ts";
import { readServerSentEvents, type IServerSentEvent } from "./sse-parser.ts";
import type { IMcpSessionLimits } from "./streamable-http-session.ts";

/** Protocol 2024-11-05: answers arrive on one event stream, messages go to a second URL. */
export class SseSession implements IMcpSession {
  readonly protocolVersions = ["2024-11-05"] as const;
  readonly #operation: IGuardedOperation;
  readonly #endpoint: URL;
  readonly #answers: AsyncGenerator<string, void, undefined>;
  readonly #exchange: JsonRpcExchange;

  private constructor(
    operation: IGuardedOperation,
    endpoint: URL,
    events: AsyncIterable<IServerSentEvent>,
    maxServerRequests: number,
  ) {
    this.#operation = operation;
    this.#endpoint = endpoint;
    this.#answers = messageTexts(events);
    this.#exchange = new JsonRpcExchange((message) => this.#post(message), maxServerRequests);
  }

  static async open(
    operation: IGuardedOperation,
    url: URL,
    limits: IMcpSessionLimits,
  ): Promise<SseSession> {
    const response = await operation.request({
      method: "GET",
      url,
      headers: { accept: EVENT_STREAM_CONTENT_TYPE },
    });
    checkStatus(response);
    if (contentTypeOf(response) !== EVENT_STREAM_CONTENT_TYPE) {
      throw invalidResponse();
    }
    const events = readServerSentEvents(response.body, limits.maxEventBytes);
    const first = await events.next();
    if (first.done === true || first.value.event !== "endpoint") {
      throw invalidResponse();
    }
    const endpoint = endpointOf(first.value.data, url);
    return new SseSession(operation, endpoint, events, limits.maxServerRequests);
  }

  async request(method: string, params: JsonObject): Promise<JsonObject> {
    const message = this.#exchange.nextRequest(method, params);
    // Both at once: a server may ask something on the stream before it accepts the POST.
    const [answer] = await Promise.all([
      this.#exchange.readAnswer(this.#answers),
      this.#post(message),
    ]);
    return answer;
  }

  async notify(method: string): Promise<void> {
    await this.#post(notificationMessage(method));
  }

  useProtocolVersion(): void {
    // This protocol has no version header.
  }

  end(): Promise<void> {
    // Closing the event stream ends the session, and the operation does that.
    return Promise.resolve();
  }

  async #post(message: OutgoingMessage): Promise<void> {
    const response = await this.#operation.request({
      method: "POST",
      url: this.#endpoint,
      headers: { "content-type": JSON_CONTENT_TYPE },
      body: JSON.stringify(message),
    });
    checkStatus(response);
  }
}

async function* messageTexts(
  events: AsyncIterable<IServerSentEvent>,
): AsyncGenerator<string, void, undefined> {
  for await (const { event, data } of events) {
    if (event === "message") yield data;
  }
}

function endpointOf(data: string, base: URL): URL {
  const endpoint = URL.parse(data, base.href);
  // Security: the credential goes to this URL, so it must be on the origin the owner saved.
  if (endpoint === null || !isHttpsOn(endpoint, base.origin)) {
    throw invalidResponse();
  }
  return endpoint;
}
