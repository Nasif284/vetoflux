import { formatRetryAfterMinutes } from "../../shared/lib/retry-after.ts";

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
