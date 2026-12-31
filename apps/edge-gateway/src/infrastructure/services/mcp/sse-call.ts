import {
  checkStatus,
  contentTypeOf,
  EVENT_STREAM_CONTENT_TYPE,
  isHttpsOn,
  JSON_CONTENT_TYPE,
  readServerSentEvents,
  type IGuardedOperation,
  type IServerSentEvent,
} from "@vetoflux/mcp-transport";
import { AnswerReader, type IAnswerReaderDeps } from "./answer-reader.ts";
import type { AnswerMessage } from "./mcp-answers.ts";
import { invalidResponse, requestMessage, type JsonObject } from "./mcp-messages.ts";
import type { IOutgoingRequest } from "./mcp-requests.ts";

export interface ISseCallDeps extends IAnswerReaderDeps {
  readonly operation: IGuardedOperation;
  readonly url: URL;
  readonly maxMessageBytes: number;
}

/** Requests over the older SSE transport: answers on one event stream, messages to a second URL. */
export class SseCall {
  readonly #operation: IGuardedOperation;
  readonly #endpoint: URL;
  readonly #texts: AsyncIterator<string, void, undefined>;
  readonly #reader: AnswerReader;

  private constructor(deps: ISseCallDeps, endpoint: URL, events: AsyncIterable<IServerSentEvent>) {
    this.#operation = deps.operation;
    this.#endpoint = endpoint;
    this.#texts = messageTexts(events);
    this.#reader = new AnswerReader(deps);
  }

  static async open(deps: ISseCallDeps): Promise<SseCall> {
    const { operation, url, maxMessageBytes } = deps;
    const headers = { accept: EVENT_STREAM_CONTENT_TYPE };
    const response = await operation.request({ method: "GET", url, headers });
    checkStatus(response);
    if (contentTypeOf(response) !== EVENT_STREAM_CONTENT_TYPE) {
      throw invalidResponse();
    }
    const events = readServerSentEvents(response.body, maxMessageBytes);
    const first = await events.next();
    if (first.done === true || first.value.event !== "endpoint") {
      throw invalidResponse();
    }
    return new SseCall(deps, endpointOf(first.value.data, url), events);
  }

  request(request: IOutgoingRequest): Promise<AnswerMessage> {
    // Both at once: a server may answer, or ask something, before it accepts the POST.
    const answer = this.#reader.read(this.#texts, request, (message) => this.send(message));
    const sent = this.send(requestMessage(request.id, request.method, request.params));
    return Promise.race([answer, sent.then(() => answer)]);
  }

  // Security: every header is written here; none comes from the agent's request.
  async send(message: JsonObject): Promise<void> {
    const response = await this.#operation.request({
      method: "POST",
      url: this.#endpoint,
      headers: { "content-type": JSON_CONTENT_TYPE },
      body: JSON.stringify(message),
      discardsBody: true,
    });
    checkStatus(response);
  }
}

async function* messageTexts(
  events: AsyncIterable<IServerSentEvent>,
): AsyncGenerator<string, void, undefined> {
  for await (const { event, data } of events) {
    if (event === "message") {
      yield data;
    }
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
