import type {
  GuardedHttpsTransport,
  IGuardedOperation,
  IGuardedResponse,
} from "@vetoflux/mcp-transport";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { NoAnswerRoomError, toUpstreamError } from "./upstream-failure.ts";

const COUNTING_STEP_BYTES = 64 * 1024;

export type OperationOpener = Pick<GuardedHttpsTransport, "open">;

export interface IUpstreamConnectionDeps {
  /** For everything but a tool call. */
  readonly shortRequests: OperationOpener;
  readonly calls: OperationOpener;
  readonly url: URL;
  readonly credential: UpstreamCredential | null;
  readonly signal: AbortSignal;
  readonly takeAnswerBytes: (bytes: number) => boolean;
  readonly maxMessageBytes: number;
  readonly maxServerRequests: number;
}

type OperationTarget = Pick<
  IUpstreamConnectionDeps,
  "url" | "credential" | "signal" | "takeAnswerBytes"
>;

/** Everything one connection has open, so that closing it leaves nothing behind. */
export class UpstreamOperations {
  readonly #target: OperationTarget;
  readonly #operations = new Set<IGuardedOperation>();
  #isClosed = false;
  #receivedBytes = 0;
  #countedBytes = 0;

  constructor(target: OperationTarget) {
    this.#target = target;
  }

  /** `isCall` when a failure can mean that the upstream already ran the call. */
  async run<Result>(isCall: boolean, work: () => Promise<Result>): Promise<Result> {
    if (this.#isClosed) {
      throw EdgeGatewayErrors.upstreamUnreachable();
    }
    try {
      return await work();
    } catch (error) {
      throw toUpstreamError(error, { isCall });
    }
  }

  open(transport: OperationOpener): IGuardedOperation {
    const { url, credential, signal } = this.#target;
    const operation = transport.open({
      origin: url.origin,
      credentialHeaders: credential?.revealHeader() ?? {},
      signal,
    });
    this.#operations.add(operation);
    return {
      request: async (request) => {
        const response = await operation.request(request);
        return { ...response, body: this.#counted(response) };
      },
      close: () => {
        operation.close();
      },
    };
  }

  async *#counted({ body }: IGuardedResponse): AsyncGenerator<Uint8Array, void, undefined> {
    for await (const chunk of body) {
      this.#receivedBytes += chunk.length;
      if (this.#receivedBytes > this.#countedBytes) {
        // In steps, so that many small chunks do not cost one entry each.
        const missing = this.#receivedBytes - this.#countedBytes;
        const step = Math.max(COUNTING_STEP_BYTES, missing);
        if (!this.#target.takeAnswerBytes(step)) {
          throw new NoAnswerRoomError();
        }
        this.#countedBytes += step;
      }
      yield chunk;
    }
  }

  close(): void {
    this.#isClosed = true;
    for (const operation of this.#operations) {
      operation.close();
    }
  }
}
