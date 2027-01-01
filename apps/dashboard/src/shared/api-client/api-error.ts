import type { components } from "./schema.gen.ts";

export type ApiErrorCode = components["schemas"]["ErrorBody"]["code"];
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
  VF_LENGTH_REQUIRED: true,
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
  VF_KEY_LIMIT: true,
  VF_UPSTREAM_UNREACHABLE: true,
  VF_CREDENTIAL_REJECTED: true,
  VF_UPSTREAM_INVALID_RESPONSE: true,
  VF_ALREADY_REVIEWED: true,
  VF_POLICY_VERSION_UNKNOWN: true,
  VF_TOO_MANY_RULES: true,
  VF_DRAFT_EXISTS: true,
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

export interface IApiErrorInit {
  readonly status: number;
  readonly code: ApiErrorCode | "UNKNOWN_ERROR";
  readonly ruleId?: string | null;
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
  readonly ruleId: string | null;
  readonly requestId: string | null;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;
  readonly details: readonly ApiErrorDetail[];

  constructor(init: IApiErrorInit) {
    // Security: error.message holds only the error code, never unvalidated server text.
    super(init.code);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.ruleId = init.ruleId ?? null;
    this.requestId = init.requestId;
    this.retryable = init.retryable;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.details = init.details;
  }
}

export class NetworkError extends Error {
  // Security: takes no cause, because an axios error holds the request body (password, credential).
  constructor() {
    super("NETWORK_ERROR");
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

function isPositiveWholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function parseErrorDetails(raw: unknown): readonly ApiErrorDetail[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const details: ApiErrorDetail[] = [];
  for (const item of raw) {
    if (isRecord(item) && typeof item["field"] === "string" && typeof item["rule"] === "string") {
      const detail: ApiErrorDetail = {
        field: item["field"],
        rule: item["rule"],
        ...(isPositiveWholeNumber(item["line"]) ? { line: item["line"] } : {}),
        ...(isPositiveWholeNumber(item["column"]) ? { column: item["column"] } : {}),
      };
      details.push(detail);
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

  if (isRecord(payload) && isRecord(payload["error"])) {
    const errorBody = payload["error"];
    const code = parseApiErrorCode(errorBody["code"]);
    const ruleId = typeof errorBody["ruleId"] === "string" ? errorBody["ruleId"] : null;
    const requestId =
      typeof errorBody["requestId"] === "string" ? errorBody["requestId"] : headerRequestId;
    const retryable = typeof errorBody["retryable"] === "boolean" ? errorBody["retryable"] : false;
    const details = parseErrorDetails(errorBody["details"]);

    return new ApiError({
      status,
      code,
      ruleId,
      requestId,
      retryable,
      retryAfterSeconds,
      details,
    });
  }

  return new ApiError({
    status,
    code: "UNKNOWN_ERROR",
    ruleId: null,
    requestId: headerRequestId,
    retryable: status >= 500,
    retryAfterSeconds,
    details: [],
  });
}
