import type { components } from "./schema.gen.ts";

export type ApiErrorCode = components["schemas"]["ErrorResponse"]["code"];
export type ApiErrorDetail = components["schemas"]["ErrorDetailResponse"];

const API_ERROR_CODES = new Set<ApiErrorCode>([
  "VF_VALIDATION_FAILED",
  "VF_OAUTH_STATE_INVALID",
  "VF_OAUTH_EMAIL_UNVERIFIED",
  "VF_TOKEN_INVALID",
  "VF_UNAUTHENTICATED",
  "VF_KEY_INVALID",
  "VF_TOKEN_EXPIRED",
  "VF_INVALID_CREDENTIALS",
  "VF_ACCOUNT_LOCKED",
  "VF_REFRESH_REUSED",
  "VF_FORBIDDEN",
  "VF_UPSTREAM_NOT_GRANTED",
  "VF_NOT_FOUND",
  "VF_VERSION_CONFLICT",
  "VF_CONFLICT",
  "VF_IN_USE",
  "VF_LAST_OWNER",
  "VF_INVITE_EXPIRED",
  "VF_PAYLOAD_TOO_LARGE",
  "VF_RULE_INVALID",
  "VF_DRAFT_NOT_VALIDATED",
  "VF_RATE_LIMITED",
  "VF_INTERNAL",
  "VF_GATEWAY_UNAVAILABLE",
  "VF_DEPENDENCY_UNAVAILABLE",
  "VF_POLICY_BLOCKED",
  "VF_APPROVAL_PENDING",
  "VF_BUDGET_EXCEEDED",
  "VF_LOOP_DETECTED",
  "VF_TOOL_HELD",
  "VF_APPROVAL_REJECTED",
  "VF_CALL_LIMIT_REACHED",
  "VF_TOOL_DISABLED",
]);

export function parseApiErrorCode(raw: unknown): ApiErrorCode | "UNKNOWN_ERROR" {
  if (typeof raw !== "string") {
    return "UNKNOWN_ERROR";
  }
  for (const known of API_ERROR_CODES) {
    if (known === raw) {
      return known;
    }
  }
  return "UNKNOWN_ERROR";
}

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
