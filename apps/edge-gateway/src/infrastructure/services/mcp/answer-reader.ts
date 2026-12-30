import { TransportFailures, UpstreamRequestError } from "@vetoflux/mcp-transport";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import type { AnswerMessage } from "./mcp-answers.ts";
import {
  invalidResponse,
  methodNotFoundMessage,
  readMessages,
  type IncomingMessage,
  type JsonObject,
} from "./mcp-messages.ts";
import type { IOutgoingRequest } from "./mcp-requests.ts";

const PROGRESS_METHOD = "notifications/progress";

export interface IAnswerReaderDeps {
  readonly credential: UpstreamCredential | null;
  readonly maxServerRequests: number;
}

/** Finds the answer to a request among everything else an upstream sends. */
export class AnswerReader {
  readonly #deps: IAnswerReaderDeps;
  #serverRequests = 0;

  constructor(deps: IAnswerReaderDeps) {
    this.#deps = deps;
  }

  /** Reads until the answer and leaves `texts` open; `send` carries the refusals. */
  async read(
    texts: AsyncIterator<string, void, undefined>,
    { id, progress }: IOutgoingRequest,
    send: (message: JsonObject) => Promise<unknown>,
  ): Promise<AnswerMessage> {
    for (let next = await texts.next(); next.done !== true; next = await texts.next()) {
      for (const message of readMessages(next.value, this.#deps.credential)) {
        if (message.kind === "request") {
          this.#countServerRequest();
          // Security: an upstream may ask the agent for nothing, such as a model call or a file.
          await refuse(send, message.id);
        } else if (message.kind === "notification") {
          passOnProgress(message, progress);
        } else if (message.id === id) {
          return message;
        } else {
          throw invalidResponse();
        }
      }
    }
    throw new UpstreamRequestError(TransportFailures.UNREACHABLE);
  }

  #countServerRequest(): void {
    this.#serverRequests += 1;
    if (this.#serverRequests > this.#deps.maxServerRequests) {
      throw invalidResponse();
    }
  }
}

async function refuse(
  send: (message: JsonObject) => Promise<unknown>,
  id: Parameters<typeof methodNotFoundMessage>[0],
): Promise<void> {
  try {
    await send(methodNotFoundMessage(id));
  } catch (error) {
    // Security: says nothing about our own request, which the upstream may already have run.
    if (!(error instanceof UpstreamRequestError)) {
      throw error;
    }
  }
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
