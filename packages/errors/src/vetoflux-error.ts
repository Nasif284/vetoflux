import { ERROR_CODES, type ErrorCode } from "./generated/codes.ts";

export interface VetofluxErrorOptions {
  requestId: string;
  ruleId?: string | null;
  /** Overrides the catalog default for this code. */
  retryable?: boolean;
  /** The underlying error. Kept for logs only; never sent to clients. */
  cause?: unknown;
}

/** The error shape every Vetoflux API returns (docs/plan/api.md "Error format"). */
export interface VetofluxErrorJSON {
  code: ErrorCode;
  message: string;
  rule_id: string | null;
  request_id: string;
  retryable: boolean;
}

export class VetofluxError extends Error {
  override readonly name = "VetofluxError";
  readonly code: ErrorCode;
  readonly ruleId: string | null;
  readonly requestId: string;
  readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, options: VetofluxErrorOptions) {
    super(message, { cause: options.cause });
    this.code = code;
    this.ruleId = options.ruleId ?? null;
    this.requestId = options.requestId;
    // When the catalog does not say a code is retryable, tell clients it is not.
    // Saying "retry" by mistake makes agents hammer a call that will keep failing.
    this.retryable = options.retryable ?? ERROR_CODES[code].retryable ?? false;
  }

  /**
   * The public shape, used by JSON.stringify. It lists fields one by one so that
   * the cause and the stack, which can hold secrets or internals, never leave the process.
   */
  toJSON(): VetofluxErrorJSON {
    return {
      code: this.code,
      message: this.message,
      rule_id: this.ruleId,
      request_id: this.requestId,
      retryable: this.retryable,
    };
  }
}

export function isVetofluxError(value: unknown): value is VetofluxError {
  // instanceof, not a shape check: a plain object with a `code` field is not trusted as one.
  return value instanceof VetofluxError;
}
