import { DomainError, ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../enums/upstream-sync-failure.enum.ts";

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

  credentialRequiredForNewUrl: () =>
    invalid(
      "A new credential is required when the base URL changes.",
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

  toolIdInvalid: () => invalid("Tool ID is not a valid UUID.", "toolId", ErrorRules.UUID),

  toolFingerprintIdInvalid: () =>
    invalid("Fingerprint ID is not a valid UUID.", "fingerprintId", ErrorRules.UUID),

  fingerprintHashInvalid: (field: string) =>
    invalid("A fingerprint hash must be 32 bytes.", field, ErrorRules.LENGTH),

  // Security: one answer for unknown ids, archived tools and ids of another workspace.
  toolNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Tool not found."),

  // Security: one answer for unknown ids, another workspace's ids and another tool's fingerprint.
  fingerprintNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Tool definition not found."),

  fingerprintAlreadyReviewed: () =>
    new DomainError(ErrorCodes.ALREADY_REVIEWED, "This tool definition was already reviewed."),

  fingerprintNotCurrent: () =>
    new DomainError(
      ErrorCodes.CONFLICT,
      "The upstream no longer serves this tool definition. Review the current one.",
    ),

  fingerprintOfAnotherTool: () =>
    new DomainError(ErrorCodes.INTERNAL, "The fingerprint belongs to another tool."),

  fingerprintLimitOutOfRange: () =>
    invalid("Limit must be a whole number from 1 to 20.", "limit", ErrorRules.RANGE),

  toolVersionConflict: () =>
    new DomainError(ErrorCodes.VERSION_CONFLICT, "The tool was changed by someone else."),

  toolLabelsInvalid: (field: string, rule: ErrorRule) =>
    invalid("The tool settings are not valid.", field, rule),

  syncNotSupported: () =>
    new DomainError(ErrorCodes.CONFLICT, "Tools can be synced from remote MCP servers only."),

  tooManyToolDefinitions: () =>
    new DomainError(
      ErrorCodes.CONFLICT,
      "This upstream has changed its tools too often. Archive it and add it again.",
    ),

  tooManyTools: () =>
    new DomainError(
      ErrorCodes.CONFLICT,
      "The workspace would have more than 5000 tools. Archive an upstream you do not need.",
    ),

  upstreamDisabled: () => new DomainError(ErrorCodes.CONFLICT, "The upstream is disabled."),

  upstreamChangedDuringSync: () =>
    new DomainError(
      ErrorCodes.VERSION_CONFLICT,
      "The upstream was changed during the sync. Sync it again.",
    ),

  // Security: also the answer for a blocked address, so nobody learns that a name is internal.
  upstreamUnreachable: (cause?: unknown) =>
    new DomainError(ErrorCodes.UPSTREAM_UNREACHABLE, "The upstream could not be reached.", {
      cause,
    }),

  credentialRejected: () =>
    new DomainError(ErrorCodes.CREDENTIAL_REJECTED, "The upstream refused the credential."),

  // Security: the details name a field of the answer, never text the upstream sent.
  upstreamInvalidResponse: (field: string, rule: ErrorRule) =>
    new DomainError(
      ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      "The upstream's answer is not a valid tool list.",
      { details: [{ field, rule }] },
    ),

  // Security: the category is for `last_error` only; the answer does not say which one it was.
  upstreamSyncFailed: (failure: UpstreamSyncFailure): DomainError => {
    switch (failure) {
      case UpstreamSyncFailures.UNREACHABLE:
      case UpstreamSyncFailures.BLOCKED_ADDRESS:
      case UpstreamSyncFailures.TLS_FAILED:
      case UpstreamSyncFailures.TIMEOUT:
      case UpstreamSyncFailures.HTTP_STATUS:
      case UpstreamSyncFailures.REDIRECT_REFUSED:
        return UpstreamsErrors.upstreamUnreachable();
      case UpstreamSyncFailures.CREDENTIAL_REJECTED:
        return UpstreamsErrors.credentialRejected();
      case UpstreamSyncFailures.TOO_LARGE:
        return UpstreamsErrors.upstreamInvalidResponse("tools", ErrorRules.LENGTH);
      case UpstreamSyncFailures.INVALID_RESPONSE:
        return UpstreamsErrors.upstreamInvalidResponse("tools", ErrorRules.FORMAT);
    }
  },

  connectionRateLimited: (retryAfterSeconds?: number) =>
    new DomainError(
      ErrorCodes.RATE_LIMITED,
      "Too many connection tests and syncs. Try again in a moment.",
      retryAfterSeconds === undefined ? {} : { retryAfterSeconds },
    ),

  credentialUnavailable: (cause?: unknown) =>
    new DomainError(ErrorCodes.INTERNAL, "The stored credential could not be used.", { cause }),
};
