import type { components } from "./schema.gen.ts";

export type ApiErrorCode = components["schemas"]["ErrorResponse"]["code"];
export type ApiErrorDetail = components["schemas"]["ErrorDetailResponse"];

const API_ERROR_CODE_MAP = {
  VF_VALIDATION_FAILED: true,
  VF_OAUTH_STATE_INVALID: true,
  VF_OAUTH_EMAIL_UNVERIFIED: true,
  VF_TOKEN_INVALID: true,
  VF_UNAUTHENTICATED: true,
  VF_KEY_INVALID: true,
  VF_TOKEN_EXPIRED: true,
  VF_INVALID_CREDENTIALS: true,
  VF_ACCOUNT_LOCKED: true,
  VF_REFRESH_REUSED: true,
  VF_FORBIDDEN: true,
  VF_UPSTREAM_NOT_GRANTED: true,
  VF_NOT_FOUND: true,
  VF_VERSION_CONFLICT: true,
  VF_CONFLICT: true,
  VF_IN_USE: true,
  VF_LAST_OWNER: true,
  VF_INVITE_EXPIRED: true,
  VF_PAYLOAD_TOO_LARGE: true,
  VF_RULE_INVALID: true,
  VF_DRAFT_NOT_VALIDATED: true,
  VF_RATE_LIMITED: true,
  VF_INTERNAL: true,
  VF_GATEWAY_UNAVAILABLE: true,
  VF_DEPENDENCY_UNAVAILABLE: true,
  VF_POLICY_BLOCKED: true,
  VF_APPROVAL_PENDING: true,
  VF_BUDGET_EXCEEDED: true,
  VF_LOOP_DETECTED: true,
  VF_TOOL_HELD: true,
  VF_APPROVAL_REJECTED: true,
  VF_CALL_LIMIT_REACHED: true,
  VF_TOOL_DISABLED: true,
} as const satisfies Record<ApiErrorCode, true>;

function isApiErrorCode(raw: string): raw is ApiErrorCode {
  return Object.hasOwn(API_ERROR_CODE_MAP, raw);
}

export function parseApiErrorCode(raw: unknown): ApiErrorCode | "UNKNOWN_ERROR" {
  if (typeof raw !== "string") {
    return "UNKNOWN_ERROR";
  }
  return isApiErrorCode(raw) ? raw : "UNKNOWN_ERROR";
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
 * Raised when a request fails before receiving an HTTP response (offline or unreachable API).
 */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super("NETWORK_ERROR", cause !== undefined ? { cause } : undefined);
    this.name = "NetworkError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readHeader(headers: Record<string, unknown>, name: string): string | null {
  const value = headers[name.toLowerCase()];
  return typeof value === "string" ? value : null;
}

function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (headerValue === null) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseErrorDetails(raw: unknown): readonly ApiErrorDetail[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const details: ApiErrorDetail[] = [];
  for (const item of raw) {
    if (isRecord(item) && typeof item["field"] === "string" && typeof item["rule"] === "string") {
      details.push({ field: item["field"], rule: item["rule"] });
    }
  }
  return details;
}

export function buildApiErrorFromResponse(
  status: number,
  headers: Record<string, unknown>,
  payload: unknown,
): ApiError {
  const headerRequestId = readHeader(headers, "x-request-id");
  const retryAfterSeconds = parseRetryAfterSeconds(readHeader(headers, "retry-after"));

  if (isRecord(payload)) {
    const code = parseApiErrorCode(payload["code"]);
    const requestId =
      typeof payload["request_id"] === "string" ? payload["request_id"] : headerRequestId;
    const retryable = typeof payload["retryable"] === "boolean" ? payload["retryable"] : false;
    const details = parseErrorDetails(payload["details"]);

    return new ApiError({
      status,
      code,
      requestId,
      retryable,
      retryAfterSeconds,
      details,
    });
  }

  return new ApiError({
    status,
    code: "UNKNOWN_ERROR",
    requestId: headerRequestId,
    retryable: status >= 500,
    retryAfterSeconds,
    details: [],
  });
}
