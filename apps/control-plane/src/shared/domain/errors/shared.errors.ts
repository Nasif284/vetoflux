import {
  DomainError,
  ErrorCodes,
  ErrorRules,
  type DomainErrorOptions,
  type ErrorDetail,
} from "@vetoflux/errors";

type CauseOption = Pick<DomainErrorOptions, "cause">;

/** Errors thrown by `src/shared`: shared value objects, guards, pipes and decorators. */
export const SharedErrors = {
  userIdInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "User ID is not a valid UUID.", {
      details: [{ field: "user_id", rule: ErrorRules.UUID }],
    }),

  emailInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Email address is not valid.", {
      details: [{ field: "email", rule: ErrorRules.EMAIL }],
    }),

  tokenHashWrongLength: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Token hash must be 32 bytes.", {
      details: [{ field: "token_hash", rule: ErrorRules.LENGTH }],
    }),

  requestValidationFailed: (details: readonly ErrorDetail[]) =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Request validation failed", { details }),

  authenticationRequired: (options: CauseOption = {}) =>
    new DomainError(ErrorCodes.UNAUTHENTICATED, "Authentication required", options),

  // Security: the same answer for a missing and another tenant's workspace, so neither is revealed.
  notFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Not found"),

  notAllowedInWorkspace: (options: CauseOption = {}) =>
    new DomainError(ErrorCodes.FORBIDDEN, "Not allowed in this workspace", options),

  currentWorkspaceMissing: () =>
    new DomainError(
      ErrorCodes.INTERNAL,
      "@CurrentWorkspace used on a route without an authorized workspace",
    ),
};
