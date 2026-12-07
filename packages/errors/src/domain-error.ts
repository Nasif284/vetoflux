import type { ErrorCode } from "./generated/codes.ts";
import { copyErrorDetails, type ErrorDetail } from "./error-detail.ts";

export interface DomainErrorOptions {
  /** Which inputs failed which rules (validation errors). */
  details?: readonly ErrorDetail[];
  /** The underlying error. Kept for logs only; never sent to clients. */
  cause?: unknown;
}

/**
 * A failure thrown by domain and application code: a catalog code and a message safe to show.
 * It has no request ID or HTTP status; the inbound adapter's error mapper adds those.
 */
export class DomainError extends Error {
  override readonly name = "DomainError";
  readonly code: ErrorCode;
  readonly details: readonly ErrorDetail[] | undefined;

  constructor(code: ErrorCode, message: string, options: DomainErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.code = code;
    this.details = copyErrorDetails(options.details);
  }
}

export function isDomainError(value: unknown): value is DomainError {
  // instanceof, not a shape check: a plain object with a `code` field is not trusted as one.
  return value instanceof DomainError;
}
