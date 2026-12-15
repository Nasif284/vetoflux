import { DomainError, ErrorCodes } from "@vetoflux/errors";

/** Every error the retention module throws. */
export const RetentionErrors = {
  batchSizeInvalid: () =>
    new DomainError(
      ErrorCodes.VALIDATION_FAILED,
      "Batch size must be a whole number of at least 1.",
    ),
};
