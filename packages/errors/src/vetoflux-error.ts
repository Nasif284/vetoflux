import { ERROR_CODES, type ErrorCode } from "./generated/codes.ts";
import { copyErrorDetails, type ErrorDetail } from "./error-detail.ts";

export interface VetofluxErrorOptions {
  requestId: string;
  ruleId?: string | null;
  retryable?: boolean;
  cause?: unknown;
  details?: readonly ErrorDetail[];
}

export interface VetofluxErrorJSON {
  code: ErrorCode;
  message: string;
  rule_id: string | null;
  request_id: string;
  retryable: boolean;
  details?: ErrorDetail[];
}

export class VetofluxError extends Error {
  override readonly name = "VetofluxError";
  readonly code: ErrorCode;
  readonly ruleId: string | null;
  readonly requestId: string;
  readonly retryable: boolean;
  readonly details: readonly ErrorDetail[] | undefined;

  constructor(code: ErrorCode, message: string, options: VetofluxErrorOptions) {
    super(message, { cause: options.cause });
    this.code = code;
    this.ruleId = options.ruleId ?? null;
    this.requestId = options.requestId;
    this.retryable = options.retryable ?? ERROR_CODES[code].retryable ?? false;
    this.details = copyErrorDetails(options.details);
  }

  /** Security: fields listed one by one, so the cause and stack never leave the process. */
  toJSON(): VetofluxErrorJSON {
    const json: VetofluxErrorJSON = {
      code: this.code,
      message: this.message,
      rule_id: this.ruleId,
      request_id: this.requestId,
      retryable: this.retryable,
    };
    if (this.details !== undefined) {
      json.details = this.details.map(({ field, rule }) => ({ field, rule }));
    }
    return json;
  }
}

export function isVetofluxError(value: unknown): value is VetofluxError {
  return value instanceof VetofluxError;
}
