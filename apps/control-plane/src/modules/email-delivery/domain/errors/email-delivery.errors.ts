import { DomainError, ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";

function invalid(message: string, field: string, rule: ErrorRule): DomainError {
  return new DomainError(ErrorCodes.VALIDATION_FAILED, message, { details: [{ field, rule }] });
}

/** Every error the email-delivery module throws. */
export const EmailDeliveryErrors = {
  batchSizeInvalid: () =>
    invalid("Batch size must be a whole number of at least 1.", "max", ErrorRules.RANGE),

  providerUnreachable: () =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "The email provider could not be reached."),

  // The use case reads the TIMEOUT rule to tell a slow provider from one that is down.
  providerTimedOut: () =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "The email provider could not be reached.", {
      details: [{ field: "email", rule: ErrorRules.TIMEOUT }],
    }),

  notQueued: () => new DomainError(ErrorCodes.CONFLICT, "This email is no longer queued."),

  templateUnknown: () => invalid("Unknown email template.", "template", ErrorRules.ONE_OF),

  linkNotOnDashboardOrigin: () =>
    invalid("Email link is not on the dashboard origin.", "link", ErrorRules.DASHBOARD_ORIGIN),

  linkExpiryInvalid: () =>
    invalid("Email link expiry is not a valid date.", "link_expires_at", ErrorRules.DATE),

  inviteNamesRequired: () =>
    invalid("An invite email needs the workspace and inviter names.", "names", ErrorRules.REQUIRED),

  namesNotAllowed: () =>
    invalid("Only an invite email carries names.", "names", ErrorRules.NOT_ALLOWED),
};
