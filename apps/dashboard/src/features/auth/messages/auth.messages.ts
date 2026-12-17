import { classifyError } from "../../../shared/errors/error-kind.ts";
import { retryAfterMinutes } from "../../../shared/lib/retry-after.ts";
import type { BannerTone } from "../../../shared/ui/banner.tsx";

export const OAUTH_LOGIN_ERROR_CODES = [
  "VF_OAUTH_STATE_INVALID",
  "VF_OAUTH_EMAIL_UNVERIFIED",
  "VF_DEPENDENCY_UNAVAILABLE",
  "VF_UNAUTHENTICATED",
] as const;

export type OAuthLoginErrorCode = (typeof OAUTH_LOGIN_ERROR_CODES)[number];

export const OAUTH_LOGIN_ERRORS: Record<OAuthLoginErrorCode, string> = {
  VF_OAUTH_STATE_INVALID: "The sign-in took too long or started in another tab. Try again.",
  VF_OAUTH_EMAIL_UNVERIFIED:
    "Your Google email isn't verified yet. Verify it with Google, or sign in with email.",
  VF_DEPENDENCY_UNAVAILABLE: "Google isn't answering right now. Try again, or sign in with email.",
  VF_UNAUTHENTICATED: "Google didn't confirm the sign-in. Try again.",
};

export interface DisplayError {
  readonly tone: BannerTone;
  readonly title: string;
  readonly message?: string;
}

export const FIELD_ERROR_MESSAGES = {
  emailInvalid: "Enter a valid email address.",
  passwordRequired: "Enter your password.",
  nameRequired: "Enter your name.",
  nameTooLong: "Use at most 100 characters.",
  passwordTooShort: "Use at least 12 characters.",
  passwordTooLong: "Use at most 128 characters.",
  confirmRequired: "Confirm your password.",
  passwordsDontMatch: "Passwords don't match.",
} as const;

export const SESSION_ENDED_BANNER: DisplayError = {
  tone: "info",
  title: "Your session ended",
  message: "Please sign in again.",
};

export const BOOT_FAILED_BANNER: DisplayError = {
  tone: "blocked",
  title: "Can't reach Vetoflux",
  message: "Check your connection, then try again.",
};

function formatTryAgainSentence(seconds: number | null): string | undefined {
  const minutes = retryAfterMinutes(seconds);
  if (minutes === null) {
    return undefined;
  }
  return minutes === 1 ? "Try again in 1 minute." : `Try again in ${String(minutes)} minutes.`;
}

function buildGenericError(requestId: string | null): DisplayError {
  return requestId !== null
    ? { tone: "blocked", title: "Something went wrong. Try again.", message: `Request ID: ${requestId}` }
    : { tone: "blocked", title: "Something went wrong. Try again." };
}

export function getOAuthErrorCopy(code: OAuthLoginErrorCode): DisplayError {
  return {
    tone: "blocked",
    title: "Google sign-in didn't work",
    message: OAUTH_LOGIN_ERRORS[code],
  };
}

export interface SignInErrorResult {
  readonly fieldErrors?: Partial<Record<"email" | "password", string>>;
  readonly bannerError?: DisplayError;
}

export function mapSignInError(error: unknown): SignInErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return { bannerError: BOOT_FAILED_BANNER };
  }
  if (classified.kind === "unexpected") {
    return { bannerError: buildGenericError(null) };
  }

  const apiError = classified.error;
  switch (apiError.code) {
    case "VF_INVALID_CREDENTIALS":
      return {
        bannerError: {
          tone: "blocked",
          title: "Email or password is wrong",
          message: "Check both and try again.",
        },
      };
    case "VF_ACCOUNT_LOCKED":
    case "VF_RATE_LIMITED": {
      const wait = formatTryAgainSentence(apiError.retryAfterSeconds);
      return {
        bannerError: {
          tone: "held",
          title: "Too many attempts",
          message: wait !== undefined ? `Sign-in is paused. ${wait}` : "Sign-in is paused.",
        },
      };
    }
    case "VF_VALIDATION_FAILED": {
      const fieldErrors: Partial<Record<"email" | "password", string>> = {};
      let hasUnknownField = apiError.details.length === 0;

      for (const detail of apiError.details) {
        if (detail.field === "email") {
          fieldErrors.email = FIELD_ERROR_MESSAGES.emailInvalid;
        } else if (detail.field === "password") {
          fieldErrors.password = FIELD_ERROR_MESSAGES.passwordRequired;
        } else {
          hasUnknownField = true;
        }
      }

      return {
        fieldErrors,
        ...(hasUnknownField ? { bannerError: buildGenericError(apiError.requestId) } : {}),
      };
    }
    default:
      return { bannerError: buildGenericError(apiError.requestId) };
  }
}

export interface SignUpErrorResult {
  readonly fieldErrors?: Partial<Record<"email", string>>;
  readonly bannerError?: DisplayError;
}

export function mapSignUpError(error: unknown): SignUpErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return { bannerError: BOOT_FAILED_BANNER };
  }
  if (classified.kind === "unexpected") {
    return { bannerError: buildGenericError(null) };
  }

  const apiError = classified.error;
  switch (apiError.code) {
    case "VF_RATE_LIMITED": {
      const wait = formatTryAgainSentence(apiError.retryAfterSeconds);
      return {
        bannerError: {
          tone: "held",
          title: "Too many sign-up requests",
          ...(wait !== undefined ? { message: wait } : {}),
        },
      };
    }
    case "VF_VALIDATION_FAILED": {
      const fieldErrors: Partial<Record<"email", string>> = {};
      let hasUnknownField = apiError.details.length === 0;

      for (const detail of apiError.details) {
        if (detail.field === "email") {
          fieldErrors.email = FIELD_ERROR_MESSAGES.emailInvalid;
        } else {
          hasUnknownField = true;
        }
      }

      return {
        fieldErrors,
        ...(hasUnknownField ? { bannerError: buildGenericError(apiError.requestId) } : {}),
      };
    }
    default:
      return { bannerError: buildGenericError(apiError.requestId) };
  }
}

export type CompleteSignUpErrorResult =
  | { readonly kind: "token-invalid" }
  | { readonly kind: "conflict" }
  | {
      readonly kind: "error";
      readonly fieldErrors?: Partial<Record<"displayName" | "password", string>>;
      readonly bannerError?: DisplayError;
    };

export function mapCompleteSignUpError(error: unknown): CompleteSignUpErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return { kind: "error", bannerError: BOOT_FAILED_BANNER };
  }
  if (classified.kind === "unexpected") {
    return { kind: "error", bannerError: buildGenericError(null) };
  }

  const apiError = classified.error;
  if (apiError.code === "VF_TOKEN_INVALID") {
    return { kind: "token-invalid" };
  }
  if (apiError.code === "VF_CONFLICT") {
    return { kind: "conflict" };
  }
  if (apiError.code === "VF_RATE_LIMITED") {
    const wait = formatTryAgainSentence(apiError.retryAfterSeconds);
    return {
      kind: "error",
      bannerError: {
        tone: "held",
        title: "Too many sign-up requests",
        ...(wait !== undefined ? { message: wait } : {}),
      },
    };
  }
  if (apiError.code === "VF_VALIDATION_FAILED") {
    const fieldErrors: Partial<Record<"displayName" | "password", string>> = {};
    let hasUnknownField = apiError.details.length === 0;

    for (const detail of apiError.details) {
      if (detail.field === "displayName") {
        fieldErrors.displayName =
          detail.rule === "maxLength"
            ? FIELD_ERROR_MESSAGES.nameTooLong
            : FIELD_ERROR_MESSAGES.nameRequired;
      } else if (detail.field === "password") {
        fieldErrors.password =
          detail.rule === "maxLength"
            ? FIELD_ERROR_MESSAGES.passwordTooLong
            : FIELD_ERROR_MESSAGES.passwordTooShort;
      } else {
        hasUnknownField = true;
      }
    }

    return {
      kind: "error",
      fieldErrors,
      ...(hasUnknownField ? { bannerError: buildGenericError(apiError.requestId) } : {}),
    };
  }

  return { kind: "error", bannerError: buildGenericError(apiError.requestId) };
}
