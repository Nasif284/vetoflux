import { ApiError } from "../../../shared/api-client/api-error.ts";
import { formatRetryAfterMinutes } from "../../../shared/lib/retry-after.ts";

export const OAUTH_LOGIN_ERRORS = {
  VF_OAUTH_STATE_INVALID: "Google sign-in expired. Please try again.",
  VF_OAUTH_EMAIL_UNVERIFIED: "Verify your email address on Google before signing in.",
  VF_DEPENDENCY_UNAVAILABLE: "Google sign-in is temporarily unavailable. Try again.",
  VF_UNAUTHENTICATED: "Could not complete Google sign-in. Please try again.",
} as const;

export type OAuthLoginErrorCode = keyof typeof OAUTH_LOGIN_ERRORS;

export interface DisplayError {
  readonly title: string;
  readonly message?: string;
}

export function getOAuthErrorCopy(code: OAuthLoginErrorCode): DisplayError {
  return { title: OAUTH_LOGIN_ERRORS[code] };
}

export function getSignInErrorCopy(
  code: string,
  retryAfterSeconds: number | null,
  requestId: string | null,
): DisplayError {
  switch (code) {
    case "VF_INVALID_CREDENTIALS":
      return { title: "Email or password is incorrect." };
    case "VF_ACCOUNT_LOCKED":
    case "VF_RATE_LIMITED":
      return {
        title: `Too many attempts. ${formatRetryAfterMinutes(retryAfterSeconds)}`,
      };
    default:
      return requestId !== null
        ? { title: "Something went wrong. Try again.", message: `Request ID: ${requestId}` }
        : { title: "Something went wrong. Try again." };
  }
}

export function getSignUpErrorCopy(
  code: string,
  retryAfterSeconds: number | null,
  requestId: string | null,
): DisplayError {
  switch (code) {
    case "VF_RATE_LIMITED":
      return {
        title: `Too many attempts. ${formatRetryAfterMinutes(retryAfterSeconds)}`,
      };
    case "VF_VALIDATION_FAILED":
      return { title: "Check the highlighted fields and try again." };
    default:
      return requestId !== null
        ? { title: "Something went wrong. Try again.", message: `Request ID: ${requestId}` }
        : { title: "Something went wrong. Try again." };
  }
}

export function mapSignInError(error: unknown): DisplayError {
  if (error instanceof ApiError) {
    return getSignInErrorCopy(error.code, error.retryAfterSeconds, error.requestId);
  }
  return { title: "Can't reach Vetoflux", message: "Check your connection, then try again." };
}

export interface SignUpErrorResult {
  readonly emailError?: string;
  readonly bannerError?: DisplayError;
}

export function mapSignUpError(error: unknown): SignUpErrorResult {
  if (error instanceof ApiError) {
    if (
      error.code === "VF_VALIDATION_FAILED" &&
      error.details.some((detail) => detail.field === "email")
    ) {
      return { emailError: "Enter a valid work email." };
    }
    return {
      bannerError: getSignUpErrorCopy(error.code, error.retryAfterSeconds, error.requestId),
    };
  }
  return {
    bannerError: {
      title: "Can't reach Vetoflux",
      message: "Check your connection, then try again.",
    },
  };
}

export type CompleteSignUpErrorResult =
  | { readonly kind: "token-invalid" }
  | { readonly kind: "conflict" }
  | { readonly kind: "field"; readonly field: "displayName" | "password"; readonly message: string }
  | { readonly kind: "banner"; readonly error: DisplayError };

export function mapCompleteSignUpError(error: unknown): CompleteSignUpErrorResult {
  if (error instanceof ApiError) {
    if (error.code === "VF_TOKEN_INVALID") {
      return { kind: "token-invalid" };
    }
    if (error.code === "VF_CONFLICT") {
      return { kind: "conflict" };
    }
    if (error.code === "VF_VALIDATION_FAILED") {
      const firstDetail = error.details[0];
      if (firstDetail?.field === "display_name") {
        return { kind: "field", field: "displayName", message: "Enter a valid name." };
      }
      if (firstDetail?.field === "password") {
        return {
          kind: "field",
          field: "password",
          message: "Password must be 12 to 128 characters.",
        };
      }
    }
    return {
      kind: "banner",
      error: getSignUpErrorCopy(error.code, error.retryAfterSeconds, error.requestId),
    };
  }
  return {
    kind: "banner",
    error: {
      title: "Can't reach Vetoflux",
      message: "Check your connection, then try again.",
    },
  };
}
