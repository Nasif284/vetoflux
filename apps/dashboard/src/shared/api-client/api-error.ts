import type { components } from "./schema.gen.ts";

export type ApiErrorCode = components["schemas"]["ErrorResponse"]["code"];
export type ApiErrorDetail = components["schemas"]["ErrorDetailResponse"];

export interface ApiErrorInit {
  readonly status: number;
  readonly code: ApiErrorCode | "UNKNOWN_ERROR";
  readonly requestId: string | null;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;
  readonly details: readonly ApiErrorDetail[];
}

/**
 * Typed error for non-2xx HTTP responses from the Vetoflux API.
 * Never stores the server's message string so UI copy always comes from local code maps.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | "UNKNOWN_ERROR";
  readonly requestId: string | null;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;
  readonly details: readonly ApiErrorDetail[];

  constructor(init: ApiErrorInit) {
    // Security: error.message holds only the error code, never unvalidated server text.
    super(init.code);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId;
    this.retryable = init.retryable;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.details = init.details;
  }
}

/**
 * Raised when fetch fails before receiving an HTTP response (offline or unreachable API).
 */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super("NETWORK_ERROR", cause !== undefined ? { cause } : undefined);
    this.name = "NetworkError";
  }
}
