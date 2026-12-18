import {
  DomainError,
  ErrorCodes,
  ErrorRules,
  type DomainErrorOptions,
  type ErrorDetail,
} from "@vetoflux/errors";

type CauseOption = Pick<DomainErrorOptions, "cause">;

export const SharedErrors = {
  userIdInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "User ID is not a valid UUID.", {
      details: [{ field: "userId", rule: ErrorRules.UUID }],
    }),

  emailInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Email address is not valid.", {
      details: [{ field: "email", rule: ErrorRules.EMAIL }],
    }),

  tokenHashWrongLength: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Token hash must be 32 bytes.", {
      details: [{ field: "tokenHash", rule: ErrorRules.LENGTH }],
    }),

  requestValidationFailed: (details: readonly ErrorDetail[]) =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Request validation failed", { details }),

  authenticationRequired: (options: CauseOption = {}) =>
    new DomainError(ErrorCodes.UNAUTHENTICATED, "Authentication required", options),

  notFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Not found"),

  notAllowedInWorkspace: (options: CauseOption = {}) =>
    new DomainError(ErrorCodes.FORBIDDEN, "Not allowed in this workspace", options),

  currentWorkspaceMissing: () =>
    new DomainError(
      ErrorCodes.INTERNAL,
      "@CurrentWorkspace used on a route without an authorized workspace",
    ),

  transactionScopeAlreadyOpen: () =>
    new DomainError(ErrorCodes.INTERNAL, "A transaction scope is already open"),

  noOpenTransactionScope: () =>
    new DomainError(ErrorCodes.INTERNAL, "No open transaction scope to join"),
};
