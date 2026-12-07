import type { ErrorCode } from "./generated/codes.ts";
import { VetofluxError } from "./vetoflux-error.ts";

export interface DomainErrorOptions {
  /** The underlying error. Kept for logs only; never sent to clients. */
  cause?: unknown;
}

/**
 * The error that domain code and use cases throw. It has a catalog code but no request ID,
 * because the request is an HTTP concern that inner layers do not know about.
 * The inbound adapter turns it into a VetofluxError with `toVetofluxError`.
 *
 * There is deliberately no `toJSON`: JSON.stringify of an Error leaves out `cause` and `stack`,
 * which can hold secrets or internals.
 */
export class DomainError extends Error {
  override readonly name = "DomainError";
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string, options: DomainErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.code = code;
  }
}

export function isDomainError(value: unknown): value is DomainError {
  // instanceof, not a shape check: a plain object with a `code` field is not trusted as one.
  return value instanceof DomainError;
}

/** Adds the request ID at the edge. The DomainError stays as `cause` so logs keep the chain. */
export function toVetofluxError(error: DomainError, requestId: string): VetofluxError {
  return new VetofluxError(error.code, error.message, { requestId, cause: error });
}
