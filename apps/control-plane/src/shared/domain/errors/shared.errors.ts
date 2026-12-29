import {
  DomainError,
  ErrorCodes,
  ErrorRules,
  type IDomainErrorOptions,
  type IErrorDetail,
  type ErrorRule,
} from "@vetoflux/errors";

type CauseOption = Pick<IDomainErrorOptions, "cause">;

export const SharedErrors = {
  userIdInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "User ID is not a valid UUID.", {
      details: [{ field: "userId", rule: ErrorRules.UUID }],
    }),

  workspaceIdInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Workspace ID is not a valid UUID.", {
      details: [{ field: "workspaceId", rule: ErrorRules.UUID }],
    }),

  limitOutOfRange: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Limit must be a whole number from 1 to 100.", {
      details: [{ field: "limit", rule: ErrorRules.RANGE }],
    }),

  pageOutOfRange: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Page must be a whole number from 1 to 10000.", {
      details: [{ field: "page", rule: ErrorRules.RANGE }],
    }),

  emailInvalid: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Email address is not valid.", {
      details: [{ field: "email", rule: ErrorRules.EMAIL }],
    }),

  tokenHashWrongLength: () =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Token hash must be 32 bytes.", {
      details: [{ field: "tokenHash", rule: ErrorRules.LENGTH }],
    }),

  toolNamesInvalid: (field: string, rule: ErrorRule) =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Tool names are not valid.", {
      details: [{ field, rule }],
    }),

  requestValidationFailed: (details: readonly IErrorDetail[]) =>
    new DomainError(ErrorCodes.VALIDATION_FAILED, "Request validation failed", { details }),

  authenticationRequired: (options: CauseOption = {}) =>
    new DomainError(ErrorCodes.UNAUTHENTICATED, "Authentication required", options),

  rateLimiterUnavailable: (cause: unknown) =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "Try again in a moment.", { cause }),

  notFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Not found"),

  notAllowedInWorkspace: (options: CauseOption = {}) =>
    new DomainError(ErrorCodes.FORBIDDEN, "Not allowed in this workspace", options),

  currentWorkspaceMissing: () =>
    new DomainError(
      ErrorCodes.INTERNAL,
      "@CurrentWorkspace used on a route without an authorized workspace",
    ),

  configVersionMissing: () =>
    new DomainError(ErrorCodes.INTERNAL, "The publication request returned no version"),

  transactionScopeAlreadyOpen: () =>
    new DomainError(ErrorCodes.INTERNAL, "A transaction scope is already open"),

  noOpenTransactionScope: () =>
    new DomainError(ErrorCodes.INTERNAL, "No open transaction scope to join"),
};
