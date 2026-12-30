import type { TransportFailure } from "./transport-failure.ts";

/** Why a call to an upstream failed. Security: the category only, never a cause or a header. */
export class UpstreamRequestError extends Error {
  readonly failure: TransportFailure;

  constructor(failure: TransportFailure) {
    super(`The upstream request failed: ${failure}.`);
    this.name = "UpstreamRequestError";
    this.failure = failure;
  }
}
