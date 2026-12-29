import type { IGuardedOperation, IGuardedResponse } from "../http/guarded-https-transport.ts";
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
  readText,
} from "./mcp-responses.ts";
import type { IMcpSession } from "./mcp-session.ts";
import { readServerSentEvents } from "./sse-parser.ts";

const SESSION_HEADER = "mcp-session-id";
// The protocol allows visible ASCII only; the length limit is ours.
const SESSION_ID = /^[\x21-\x7e]{1,1024}$/;

export interface IMcpSessionLimits {
  maxEventBytes: number;
  maxServerRequests: number;
}

export class StreamableHttpSession implements IMcpSession {
  readonly protocolVersions = ["2025-06-18", "2025-03-26"] as const;
  readonly #operation: IGuardedOperation;
  readonly #url: URL;
  readonly #maxEventBytes: number;
  readonly #exchange: JsonRpcExchange;
  #sessionHeaders: Record<string, string> = {};

  constructor(operation: IGuardedOperation, url: URL, limits: IMcpSessionLimits) {
    this.#operation = operation;
    this.#url = url;
    this.#maxEventBytes = limits.maxEventBytes;
    this.#exchange = new JsonRpcExchange(
      (message) => this.#post(message),
      limits.maxServerRequests,
    );
  }

  async request(method: string, params: JsonObject): Promise<JsonObject> {
    const response = await this.#post(this.#exchange.nextRequest(method, params));
    this.#keepSessionId(response);
    const texts = this.#textsOf(response);
    try {
      return await this.#exchange.readAnswer(texts);
    } finally {
      await texts.return();
    }
  }

  async notify(method: string): Promise<void> {
    await this.#post(notificationMessage(method));
  }

  useProtocolVersion(version: string): void {
    this.#sessionHeaders["mcp-protocol-version"] = version;
  }

  async end(): Promise<void> {
    if (this.#sessionHeaders[SESSION_HEADER] !== undefined) {
      const headers = this.#sessionHeaders;
      await this.#operation.request({ method: "DELETE", url: this.#url, headers });
    }
  }

  async #post(message: OutgoingMessage): Promise<IGuardedResponse> {
    const response = await this.#operation.request({
      method: "POST",
      url: this.#url,
      headers: {
        ...this.#sessionHeaders,
        accept: `${JSON_CONTENT_TYPE}, ${EVENT_STREAM_CONTENT_TYPE}`,
        "content-type": JSON_CONTENT_TYPE,
      },
      body: JSON.stringify(message),
    });
    checkStatus(response);
    return response;
  }

  #keepSessionId({ headers }: IGuardedResponse): void {
    const sessionId = headers[SESSION_HEADER];
    if (sessionId === undefined) {
      return;
    }
    if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) {
      throw invalidResponse();
    }
    this.#sessionHeaders[SESSION_HEADER] = sessionId;
  }

  async *#textsOf(response: IGuardedResponse): AsyncGenerator<string, void, undefined> {
    const contentType = contentTypeOf(response);
    if (contentType === JSON_CONTENT_TYPE) {
      yield await readText(response);
    } else if (contentType === EVENT_STREAM_CONTENT_TYPE) {
      for await (const { event, data } of readServerSentEvents(
        response.body,
        this.#maxEventBytes,
      )) {
        if (event === "message") yield data;
      }
    } else {
      throw invalidResponse();
    }
  }
}
