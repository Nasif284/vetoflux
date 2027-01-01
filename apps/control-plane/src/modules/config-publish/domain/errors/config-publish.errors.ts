import { DomainError, ErrorCodes } from "@vetoflux/errors";

export const ConfigPublishErrors = {
  configVersionInvalid: () =>
    new DomainError(ErrorCodes.INTERNAL, "A config version must be a whole number of at least 1."),

  bundleHashInvalid: () => new DomainError(ErrorCodes.INTERNAL, "A bundle hash must be 32 bytes."),

  snapshotMissing: () =>
    new DomainError(ErrorCodes.INTERNAL, "The claimed workspace could not be read."),

  snapshotOutOfStep: () =>
    new DomainError(
      ErrorCodes.INTERNAL,
      "The workspace's config version does not match its newest pending publication.",
    ),

  publicationNotPending: () =>
    new DomainError(ErrorCodes.CONFLICT, "The publication is no longer pending."),

  bundleValueUnknown: (field: string) =>
    new DomainError(ErrorCodes.INTERNAL, `The bundle has no value for the stored ${field}.`),

  activePolicyUnusable: () =>
    new DomainError(
      ErrorCodes.INTERNAL,
      "The active policy's stored bundle is missing or does not match its hash.",
    ),

  storeUnavailable: (cause: unknown) =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "The config store could not be reached.", {
      cause,
    }),

  storeStateInvalid: () =>
    new DomainError(ErrorCodes.INTERNAL, "The config store holds a pointer that cannot be read."),

  storeAccessDenied: () =>
    new DomainError(ErrorCodes.INTERNAL, "The config store refuses a command this login needs."),

  bundleMissing: () =>
    new DomainError(ErrorCodes.CONFLICT, "The new bundle was gone before the pointer moved."),

  bundleTooLarge: () =>
    new DomainError(ErrorCodes.PAYLOAD_TOO_LARGE, "The workspace's bundle is over the size limit."),

  transactionTimedOut: () =>
    new DomainError(ErrorCodes.INTERNAL, "The database transaction did not end in time."),

  pointerNotMoved: () =>
    new DomainError(ErrorCodes.CONFLICT, "Another publisher already moved the pointer."),

  publishTooSlow: () =>
    new DomainError(ErrorCodes.INTERNAL, "Publishing took too long and was stopped."),
};
