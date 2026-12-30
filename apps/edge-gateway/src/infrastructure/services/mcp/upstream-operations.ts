import type { GuardedHttpsTransport, IGuardedOperation } from "@vetoflux/mcp-transport";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { toUpstreamError } from "./upstream-failure.ts";

export type OperationOpener = Pick<GuardedHttpsTransport, "open">;

export interface IUpstreamConnectionDeps {
  /** For everything but a tool call. */
  readonly shortRequests: OperationOpener;
  readonly calls: OperationOpener;
  readonly url: URL;
  readonly credential: UpstreamCredential | null;
  readonly signal: AbortSignal;
  readonly maxMessageBytes: number;
  readonly maxServerRequests: number;
}

/** Everything one connection has open, so that closing it leaves nothing behind. */
export class UpstreamOperations {
  readonly #target: Pick<IUpstreamConnectionDeps, "url" | "credential" | "signal">;
  readonly #operations = new Set<IGuardedOperation>();
  #isClosed = false;

  constructor(target: Pick<IUpstreamConnectionDeps, "url" | "credential" | "signal">) {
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
    return operation;
  }

  close(): void {
    this.#isClosed = true;
    for (const operation of this.#operations) {
      operation.close();
    }
  }
}
