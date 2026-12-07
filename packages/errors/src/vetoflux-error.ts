import { ERROR_CODES, type ErrorCode } from "./generated/codes.ts";

/** One failed input check: the field path and the rule name. Never the submitted value. */
export interface ErrorDetail {
  field: string;
  rule: string;
}

export interface VetofluxErrorOptions {
  requestId: string;
  ruleId?: string | null;
  /** Overrides the catalog default for this code. */
  retryable?: boolean;
  /** The underlying error. Kept for logs only; never sent to clients. */
  cause?: unknown;
  /** Which inputs failed which rules (validation errors). */
  details?: readonly ErrorDetail[];
}

/** The error shape every Vetoflux API returns (docs/plan/api.md "Error format"). */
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
    // When the catalog does not say a code is retryable, tell clients it is not.
    // Saying "retry" by mistake makes agents hammer a call that will keep failing.
    this.retryable = options.retryable ?? ERROR_CODES[code].retryable ?? false;
    // Security: copy only field and rule, so a submitted value passed in by mistake (for example a
    // password) can never reach a response.
    this.details = options.details?.map(({ field, rule }) => Object.freeze({ field, rule }));
  }

  /**
   * The public shape, used by JSON.stringify. It lists fields one by one so that
   * the cause and the stack, which can hold secrets or internals, never leave the process.
   */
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
  // instanceof, not a shape check: a plain object with a `code` field is not trusted as one.
  return value instanceof VetofluxError;
}
