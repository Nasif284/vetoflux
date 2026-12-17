import type { ErrorCode } from "./generated/codes.ts";
import { copyErrorDetails, type ErrorDetail } from "./error-detail.ts";

export interface DomainErrorOptions {
  details?: readonly ErrorDetail[];
  cause?: unknown;
}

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
  return value instanceof DomainError;
}
