import {
  buildGenericErrorCopy,
  defaultErrorCopy,
  formatTryAgainSentence,
  NETWORK_ERROR_COPY,
  type IDisplayError,
} from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { toFieldErrors, type IFieldMapping } from "../../../shared/errors/field-errors.ts";

export type { IDisplayError };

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

export const FIELD_ERROR_MESSAGES = {
  emailInvalid: "Enter a valid email address.",
  passwordRequired: "Enter your password.",
  nameRequired: "Enter your name.",
  nameTooLong: "Use at most 100 characters.",
  passwordTooShort: "Use at least 12 characters.",
  passwordTooLong: "Use at most 128 characters.",
  confirmRequired: "Confirm your password.",
  passwordsDontMatch: "Passwords don't match.",
  passwordLength: "Use 12 to 128 characters.",
} as const;

export const SESSION_ENDED_BANNER: IDisplayError = {
  tone: "info",
  title: "Your session ended",
  message: "Please sign in again.",
};

export const BOOT_FAILED_BANNER: IDisplayError = NETWORK_ERROR_COPY;

export function getOAuthErrorCopy(code: OAuthLoginErrorCode): IDisplayError {
  return {
    tone: "blocked",
    title: "Google sign-in didn't work",
    message: OAUTH_LOGIN_ERRORS[code],
  };
}

const SIGN_IN_FIELDS: Readonly<Record<string, IFieldMapping<"email" | "password">>> = {
  email: { field: "email", message: () => FIELD_ERROR_MESSAGES.emailInvalid },
  password: { field: "password", message: () => FIELD_ERROR_MESSAGES.passwordRequired },
};

export interface ISignInErrorResult {
  readonly fieldErrors?: Partial<Record<"email" | "password", string>>;
  readonly bannerError?: IDisplayError;
}

export function mapSignInError(error: unknown): ISignInErrorResult {
  const classified = classifyError(error);
  if (classified.kind !== "api") {
    return { bannerError: defaultErrorCopy(error) };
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
      const { fieldErrors, hasUnknownField } = toFieldErrors(apiError, SIGN_IN_FIELDS);
      return {
        fieldErrors,
        ...(hasUnknownField ? { bannerError: buildGenericErrorCopy(apiError.requestId) } : {}),
      };
    }
    default:
      return { bannerError: defaultErrorCopy(error) };
  }
}

const SIGN_UP_FIELDS: Readonly<Record<string, IFieldMapping<"email">>> = {
  email: { field: "email", message: () => FIELD_ERROR_MESSAGES.emailInvalid },
};

export interface ISignUpErrorResult {
  readonly fieldErrors?: Partial<Record<"email", string>>;
  readonly bannerError?: IDisplayError;
}

export function mapSignUpError(error: unknown): ISignUpErrorResult {
  const classified = classifyError(error);
  if (classified.kind !== "api") {
    return { bannerError: defaultErrorCopy(error) };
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
      const { fieldErrors, hasUnknownField } = toFieldErrors(apiError, SIGN_UP_FIELDS);
      return {
        fieldErrors,
        ...(hasUnknownField ? { bannerError: buildGenericErrorCopy(apiError.requestId) } : {}),
      };
    }
    default:
      return { bannerError: defaultErrorCopy(error) };
  }
}

function buildCompleteSignUpFields(
  passwordLength: number,
): Readonly<Record<string, IFieldMapping<"displayName" | "password">>> {
  return {
    displayName: {
      field: "displayName",
      message: (rule) =>
        rule === "maxLength"
          ? FIELD_ERROR_MESSAGES.nameTooLong
          : FIELD_ERROR_MESSAGES.nameRequired,
    },
    password: {
      field: "password",
      message: (rule) =>
        rule === "maxLength" || (rule === "length" && passwordLength > 128)
          ? FIELD_ERROR_MESSAGES.passwordTooLong
          : FIELD_ERROR_MESSAGES.passwordTooShort,
    },
  };
}

export type CompleteSignUpErrorResult =
  | { readonly kind: "token-invalid" }
  | { readonly kind: "conflict" }
  | {
      readonly kind: "error";
      readonly fieldErrors?: Partial<Record<"displayName" | "password", string>>;
      readonly bannerError?: IDisplayError;
    };

export function mapCompleteSignUpError(
  error: unknown,
  passwordLength: number,
): CompleteSignUpErrorResult {
  const classified = classifyError(error);
  if (classified.kind !== "api") {
    return { kind: "error", bannerError: defaultErrorCopy(error) };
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
    const { fieldErrors, hasUnknownField } = toFieldErrors(
      apiError,
      buildCompleteSignUpFields(passwordLength),
    );
    return {
      kind: "error",
      fieldErrors,
      ...(hasUnknownField ? { bannerError: buildGenericErrorCopy(apiError.requestId) } : {}),
    };
  }

  return { kind: "error", bannerError: defaultErrorCopy(error) };
}

export type InviteSignUpErrorResult =
  | { readonly kind: "invalid" | "expired" | "conflict" }
  | {
      readonly kind: "error";
      readonly fieldErrors?: Readonly<Record<string, string>>;
      readonly bannerError?: IDisplayError;
    };

export function mapInviteSignUpError(
  error: unknown,
  passwordLength: number,
): InviteSignUpErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    const apiError = classified.error;
    if (apiError.status === 410 || apiError.code === "VF_INVITE_EXPIRED") {
      return { kind: "expired" };
    }
    if (apiError.code === "VF_TOKEN_INVALID") {
      return { kind: "invalid" };
    }
    if (apiError.code === "VF_CONFLICT") {
      return { kind: "conflict" };
    }
  }
  const fallback = mapCompleteSignUpError(error, passwordLength);
  if (fallback.kind === "token-invalid") {
    return { kind: "invalid" };
  }
  if (fallback.kind === "conflict") {
    return { kind: "conflict" };
  }
  return fallback;
}

const FORGOT_PASSWORD_FIELDS: Readonly<Record<string, IFieldMapping<"email">>> = {
  email: { field: "email", message: () => FIELD_ERROR_MESSAGES.emailInvalid },
};

export interface IForgotPasswordErrorResult {
  readonly fieldErrors?: Partial<Record<"email", string>>;
  readonly bannerError?: IDisplayError;
}

function tooManyResetRequests(retryAfterSeconds: number | null): IDisplayError {
  return {
    tone: "held",
    title: "Too many requests",
    message: formatTryAgainSentence(retryAfterSeconds) ?? "Try again later.",
  };
}

export function mapForgotPasswordError(error: unknown): IForgotPasswordErrorResult {
  const classified = classifyError(error);
  if (classified.kind !== "api") {
    return { bannerError: defaultErrorCopy(error) };
  }

  const apiError = classified.error;
  switch (apiError.code) {
    case "VF_RATE_LIMITED":
      return { bannerError: tooManyResetRequests(apiError.retryAfterSeconds) };
    case "VF_VALIDATION_FAILED": {
      const { fieldErrors, hasUnknownField } = toFieldErrors(apiError, FORGOT_PASSWORD_FIELDS);
      return {
        fieldErrors,
        ...(hasUnknownField ? { bannerError: buildGenericErrorCopy(apiError.requestId) } : {}),
      };
    }
    default:
      return { bannerError: defaultErrorCopy(error) };
  }
}

export interface ISendAgainError {
  readonly bannerError: IDisplayError;
  readonly canSendAgain: boolean;
}

// "Send again" posts the email already accepted once, so there is no field to show an error
// under: every failure becomes a banner. Only a rate limit hides the action (frame 180:2068).
export function mapSendAgainError(error: unknown): ISendAgainError {
  const classified = classifyError(error);
  if (classified.kind === "api" && classified.error.code === "VF_RATE_LIMITED") {
    return {
      bannerError: tooManyResetRequests(classified.error.retryAfterSeconds),
      canSendAgain: false,
    };
  }
  if (classified.kind === "api" && classified.error.code === "VF_VALIDATION_FAILED") {
    return { bannerError: buildGenericErrorCopy(classified.error.requestId), canSendAgain: true };
  }
  return { bannerError: defaultErrorCopy(error), canSendAgain: true };
}

const RESET_PASSWORD_FIELDS: Readonly<Record<string, IFieldMapping<"password">>> = {
  password: { field: "password", message: () => FIELD_ERROR_MESSAGES.passwordLength },
};

export type ResetPasswordErrorResult =
  | { readonly kind: "token-invalid" }
  | {
      readonly kind: "error";
      readonly fieldErrors?: Partial<Record<"password", string>>;
      readonly bannerError?: IDisplayError;
    };

export function mapResetPasswordError(error: unknown): ResetPasswordErrorResult {
  const classified = classifyError(error);
  if (classified.kind !== "api") {
    return { kind: "error", bannerError: defaultErrorCopy(error) };
  }

  const apiError = classified.error;
  switch (apiError.code) {
    case "VF_TOKEN_INVALID":
      return { kind: "token-invalid" };
    case "VF_RATE_LIMITED":
      return { kind: "error", bannerError: tooManyResetRequests(apiError.retryAfterSeconds) };
    case "VF_VALIDATION_FAILED": {
      const { fieldErrors, hasUnknownField } = toFieldErrors(apiError, RESET_PASSWORD_FIELDS);
      return {
        kind: "error",
        fieldErrors,
        ...(hasUnknownField ? { bannerError: buildGenericErrorCopy(apiError.requestId) } : {}),
      };
    }
    default:
      return { kind: "error", bannerError: defaultErrorCopy(error) };
  }
}
