import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";

export const IdentityErrors = {
  signInAgain: () => new DomainError(ErrorCodes.UNAUTHENTICATED, "Please sign in again."),

  sessionExpired: () => new DomainError(ErrorCodes.TOKEN_EXPIRED, "Your session has expired."),

  refreshReused: () =>
    new DomainError(ErrorCodes.REFRESH_REUSED, "This session was ended. Please sign in again."),

  accountLocked: () =>
    new DomainError(ErrorCodes.ACCOUNT_LOCKED, "Too many failed sign-ins. Try again later."),

  invalidCredentials: () =>
    new DomainError(ErrorCodes.INVALID_CREDENTIALS, "The email or password is wrong."),

  signUpRateLimited: () =>
    new DomainError(ErrorCodes.RATE_LIMITED, "Too many sign-up emails. Try again later."),

  passwordResetRateLimited: (retryAfterSeconds: number) =>
    new DomainError(ErrorCodes.RATE_LIMITED, "Too many reset requests. Try again later.", {
      retryAfterSeconds,
    }),

  rateLimiterUnavailable: (cause: unknown) =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "Try again in a moment.", { cause }),

  accountExists: () =>
    new DomainError(ErrorCodes.CONFLICT, "An account with this email already exists."),

  // Security: one error for unknown, used, expired and superseded links, so none is told apart.
  linkInvalid: () =>
    new DomainError(ErrorCodes.TOKEN_INVALID, "The link is invalid or has expired."),

  requestNotFromDashboard: () =>
    new DomainError(ErrorCodes.FORBIDDEN, "This request must come from the dashboard."),

  googleStateInvalid: () =>
    new DomainError(ErrorCodes.OAUTH_STATE_INVALID, "Google sign-in failed. Please try again."),

  googleEmailUnverified: () =>
    new DomainError(
      ErrorCodes.OAUTH_EMAIL_UNVERIFIED,
      "Google has not verified this email address.",
    ),

  googleSignInFailed: () => new DomainError(ErrorCodes.UNAUTHENTICATED, "Google sign-in failed."),

  googleUnavailable: () =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "Google sign-in is unavailable."),

  userEmailTaken: () => new DomainError(ErrorCodes.CONFLICT, "An account with this email exists."),

  userChanged: () => new DomainError(ErrorCodes.VERSION_CONFLICT, "The user changed meanwhile."),

  externalLoginLinked: () =>
    new DomainError(ErrorCodes.CONFLICT, "This sign-in method is already linked."),

  refreshFamilyExpired: () =>
    new DomainError(ErrorCodes.INTERNAL, "Cannot issue a refresh token into an expired family."),

  refreshTokenAlreadyReplaced: () =>
    new DomainError(ErrorCodes.INTERNAL, "Refresh token was already replaced or revoked."),

  refreshTokenReplacesItself: () =>
    new DomainError(ErrorCodes.INTERNAL, "A refresh token cannot replace itself."),

  rehashWithoutPassword: () =>
    new DomainError(ErrorCodes.INTERNAL, "Only a user with a password can have it rehashed."),

  passwordLength: (min: number, max: number) =>
    new DomainError(
      ErrorCodes.VALIDATION_FAILED,
      `Password must be ${String(min)} to ${String(max)} characters.`,
      { details: [{ field: "password", rule: ErrorRules.LENGTH }] },
    ),

  passwordHashNotArgon2id: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Password hash is not an Argon2id hash.", {
      details: [{ field: "passwordHash", rule: ErrorRules.ARGON2ID }],
    }),

  displayNameInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Display name is not valid.", {
      details: [{ field: "displayName", rule: ErrorRules.DISPLAY_NAME }],
    }),

  returnPathInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Return path is not a dashboard path.", {
      details: [{ field: "returnTo", rule: ErrorRules.RETURN_PATH }],
    }),

  actionTokenPurposeUnknown: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Unknown action token purpose.", {
      details: [{ field: "purpose", rule: ErrorRules.ONE_OF }],
    }),

  providerUserIdInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Provider user ID is not valid.", {
      details: [{ field: "providerUserId", rule: ErrorRules.PRINTABLE_ASCII_1_255 }],
    }),

  invitedUserScopeMismatch: () =>
    new DomainError(ErrorCodes.INTERNAL, "The invited account was not joined to a workspace."),
};
