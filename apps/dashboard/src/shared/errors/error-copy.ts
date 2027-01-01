import type { ApiError, ApiErrorCode } from "../api-client/api-error.ts";
import { retryAfterMinutes } from "../lib/retry-after.ts";
import type { BannerTone } from "../ui/banner.tsx";
import { classifyError } from "./error-kind.ts";

export interface IDisplayError {
  readonly tone: BannerTone;
  readonly title: string;
  readonly message?: string;
}

export const NETWORK_ERROR_COPY: IDisplayError = {
  tone: "blocked",
  title: "Can't reach Vetoflux",
  message: "Check your connection, then try again.",
};

export function formatTryAgainSentence(seconds: number | null): string | undefined {
  const minutes = retryAfterMinutes(seconds);
  if (minutes === null) {
    return undefined;
  }
  return minutes === 1 ? "Try again in 1 minute." : `Try again in ${String(minutes)} minutes.`;
}

export function buildGenericErrorCopy(requestId: string | null): IDisplayError {
  return requestId !== null
    ? {
        tone: "blocked",
        title: "Something went wrong. Try again.",
        message: `Request ID: ${requestId}`,
      }
    : { tone: "blocked", title: "Something went wrong. Try again." };
}

type ErrorCopyEntry = ((error: ApiError) => IDisplayError) | null;

const API_ERROR_COPY_TABLE = {
  VF_VALIDATION_FAILED: null,
  VF_OAUTH_STATE_INVALID: null,
  VF_OAUTH_EMAIL_UNVERIFIED: null,
  VF_TOKEN_INVALID: null,
  VF_UNAUTHENTICATED: null,
  VF_KEY_INVALID: null,
  VF_TOKEN_EXPIRED: null,
  VF_INVALID_CREDENTIALS: null,
  VF_ACCOUNT_LOCKED: null,
  VF_REFRESH_REUSED: null,
  VF_FORBIDDEN: null,
  VF_UPSTREAM_NOT_GRANTED: null,
  VF_NOT_FOUND: null,
  VF_VERSION_CONFLICT: null,
  VF_CONFLICT: null,
  VF_IN_USE: null,
  VF_LAST_OWNER: null,
  VF_INVITE_EXPIRED: null,
  VF_LENGTH_REQUIRED: null,
  VF_PAYLOAD_TOO_LARGE: null,
  VF_RULE_INVALID: null,
  VF_DRAFT_NOT_VALIDATED: null,
  VF_RATE_LIMITED: (error: ApiError): IDisplayError => {
    const wait = formatTryAgainSentence(error.retryAfterSeconds);
    return {
      tone: "held",
      title: "Too many requests",
      ...(wait !== undefined ? { message: wait } : {}),
    };
  },
  VF_INTERNAL: null,
  VF_GATEWAY_UNAVAILABLE: null,
  VF_DEPENDENCY_UNAVAILABLE: null,
  VF_POLICY_BLOCKED: null,
  VF_APPROVAL_PENDING: null,
  VF_BUDGET_EXCEEDED: null,
  VF_LOOP_DETECTED: null,
  VF_TOOL_HELD: null,
  VF_APPROVAL_REJECTED: null,
  VF_CALL_LIMIT_REACHED: null,
  VF_TOOL_DISABLED: null,
  VF_KEY_LIMIT: null,
  VF_UPSTREAM_UNREACHABLE: null,
  VF_CREDENTIAL_REJECTED: null,
  VF_UPSTREAM_INVALID_RESPONSE: null,
  VF_ALREADY_REVIEWED: null,
  VF_POLICY_VERSION_UNKNOWN: null,
  VF_TOO_MANY_RULES: null,
  VF_DRAFT_EXISTS: null,
  UNKNOWN_ERROR: null,
} as const satisfies Record<ApiErrorCode | "UNKNOWN_ERROR", ErrorCopyEntry>;

export function defaultErrorCopy(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return NETWORK_ERROR_COPY;
  }
  if (classified.kind === "unexpected") {
    return buildGenericErrorCopy(null);
  }
  const formatter = API_ERROR_COPY_TABLE[classified.error.code];
  if (formatter !== null) {
    return formatter(classified.error);
  }
  return buildGenericErrorCopy(classified.error.requestId);
}
