import type { UpstreamSyncFailure } from "../../../domain/enums/upstream-sync-failure.enum.ts";

/** Why a call to an upstream failed. Security: the category only, never a cause or a header. */
export class UpstreamRequestError extends Error {
  readonly failure: UpstreamSyncFailure;

  constructor(failure: UpstreamSyncFailure) {
    super(`The upstream request failed: ${failure}.`);
    this.name = "UpstreamRequestError";
    this.failure = failure;
  }
}
