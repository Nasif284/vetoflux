import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamRequestError } from "../http/upstream-request-error.ts";
import {
  invalidResponse,
  methodNotFoundMessage,
  parseMessages,
  requestMessage,
  type JsonObject,
  type OutgoingMessage,
} from "./json-rpc-messages.ts";

/** Numbers our requests, finds their answers and refuses every request the server makes. */
export class JsonRpcExchange {
  readonly #send: (message: OutgoingMessage) => Promise<unknown>;
  readonly #maxServerRequests: number;
  #lastId = 0;
  #serverRequests = 0;

  constructor(send: (message: OutgoingMessage) => Promise<unknown>, maxServerRequests: number) {
    this.#send = send;
    this.#maxServerRequests = maxServerRequests;
  }

  nextRequest(method: string, params: JsonObject): OutgoingMessage {
    this.#lastId += 1;
    return requestMessage(this.#lastId, method, params);
  }

  /** Reads until the answer to the last request; leaves `texts` open for the caller. */
  async readAnswer(texts: AsyncIterator<string, void, undefined>): Promise<JsonObject> {
    for (let next = await texts.next(); next.done !== true; next = await texts.next()) {
      for (const message of parseMessages(next.value)) {
        if (message.kind === "request") {
          await this.#refuse(message.id);
        } else if (message.kind === "result") {
          if (message.id !== this.#lastId) {
            throw invalidResponse();
          }
          return message.result;
        }
      }
    }
    throw invalidResponse();
  }

  // Security: sampling, elicitation and any other request is refused, never acted on.
  async #refuse(id: string | number): Promise<void> {
    this.#serverRequests += 1;
    // Security: each refusal is a new connection, so a server cannot make us open thousands.
    if (this.#serverRequests > this.#maxServerRequests) {
      throw new UpstreamRequestError(UpstreamSyncFailures.TOO_LARGE);
    }
    await this.#send(methodNotFoundMessage(id));
  }
}
