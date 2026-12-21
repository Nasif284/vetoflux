import { DomainError, ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";

function invalid(message: string, field: string, rule: ErrorRule): DomainError {
  return new DomainError(ErrorCodes.VALIDATION_FAILED, message, { details: [{ field, rule }] });
}

export const UpstreamsErrors = {
  upstreamIdInvalid: () =>
    invalid("Upstream ID is not a valid UUID.", "upstreamId", ErrorRules.UUID),

  nameInvalid: () =>
    invalid(
      "Name must be 2 to 50 lower-case letters, digits, hyphens or underscores.",
      "name",
      ErrorRules.PATTERN,
    ),

  // Security: one answer for unknown ids and ids of another workspace.
  upstreamNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Upstream not found."),

  upstreamNameTaken: () =>
    new DomainError(ErrorCodes.CONFLICT, "An upstream with this name already exists."),

  upstreamArchived: () => new DomainError(ErrorCodes.CONFLICT, "The upstream is archived."),

  upstreamInUse: () =>
    new DomainError(ErrorCodes.IN_USE, "Remove the agent grants before archiving the upstream."),

  versionConflict: () =>
    new DomainError(ErrorCodes.VERSION_CONFLICT, "The upstream was changed by someone else."),

  settingsInvalid: (field: string, rule: ErrorRule) =>
    invalid("The upstream settings are not valid together.", field, rule),

  baseUrlInvalid: (rule: ErrorRule) =>
    invalid(
      "Base URL must be a public https URL without credentials, query or fragment.",
      "baseUrl",
      rule,
    ),

  authHeaderNameInvalid: (rule: ErrorRule) =>
    invalid("Auth header name is not allowed.", "authHeaderName", rule),

  // Security: the message and details name the field only, never the submitted value.
  credentialInvalid: (field: string, rule: ErrorRule) =>
    invalid("The credential is not valid.", field, rule),

  credentialRequired: () =>
    invalid("This auth type needs a credential.", "credential", ErrorRules.REQUIRED),

  credentialNotAllowed: () =>
    invalid("Auth type none takes no credential.", "credential", ErrorRules.NOT_ALLOWED),

  credentialRequiredForNewOrigin: () =>
    invalid(
      "A new credential is required when the base URL moves to another origin.",
      "credential",
      ErrorRules.REQUIRED,
    ),

  credentialVersionInvalid: () =>
    invalid(
      "Credential version must be a whole number from 1.",
      "credentialVersion",
      ErrorRules.RANGE,
    ),

  sealFailed: (cause?: unknown) =>
    new DomainError(ErrorCodes.INTERNAL, "The credential could not be stored.", { cause }),
};
