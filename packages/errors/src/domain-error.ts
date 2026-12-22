import type { ErrorCode } from "./generated/codes.ts";
import { copyErrorDetails, type ErrorDetail } from "./error-detail.ts";

export interface DomainErrorOptions {
  details?: readonly ErrorDetail[];
  cause?: unknown;
  /** Seconds until a refused request may be tried again; kept only when a positive integer. */
  retryAfterSeconds?: number;
}

export class DomainError extends Error {
  override readonly name = "DomainError";
  readonly code: ErrorCode;
  readonly details: readonly ErrorDetail[] | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: ErrorCode, message: string, options: DomainErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.code = code;
    this.details = copyErrorDetails(options.details);
    this.retryAfterSeconds = positiveInteger(options.retryAfterSeconds);
  }
}

function positiveInteger(value: number | undefined): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function isDomainError(value: unknown): value is DomainError {
  return value instanceof DomainError;
}
