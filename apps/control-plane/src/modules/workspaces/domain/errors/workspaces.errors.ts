import { DomainError, ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";

function invalid(message: string, field: string, rule: ErrorRule): DomainError {
  return new DomainError(ErrorCodes.VALIDATION_FAILED, message, { details: [{ field, rule }] });
}

/** Every error the workspaces module throws. */
export const WorkspacesErrors = {
  limitOutOfRange: () =>
    invalid("Limit must be a whole number from 1 to 100.", "limit", ErrorRules.RANGE),

  cursorInvalid: () => invalid("Cursor is not valid.", "cursor", ErrorRules.CURSOR),

  versionOutOfRange: () =>
    invalid("Version must be a whole number from 1.", "version", ErrorRules.RANGE),

  idempotencyKeyInvalid: () =>
    invalid("Idempotency-Key is not valid.", "Idempotency-Key", ErrorRules.FORMAT),

  idempotencyKeyReused: () =>
    new DomainError(ErrorCodes.CONFLICT, "Idempotency-Key was used with a different request."),

  idempotencyResultUnreadable: () =>
    new DomainError(ErrorCodes.INTERNAL, "A stored Idempotency-Key result is unreadable."),

  signInAgain: () => new DomainError(ErrorCodes.UNAUTHENTICATED, "Sign in again."),

  accountGone: () => new DomainError(ErrorCodes.UNAUTHENTICATED, "Your account no longer exists."),

  notAllowed: () => new DomainError(ErrorCodes.FORBIDDEN, "Not allowed in this workspace."),

  notAMember: () =>
    new DomainError(ErrorCodes.FORBIDDEN, "You are not a member of this workspace."),

  roleChangeNotAllowed: () =>
    new DomainError(ErrorCodes.FORBIDDEN, "Your role does not allow this change."),

  lastOwner: () =>
    new DomainError(ErrorCodes.LAST_OWNER, "A workspace must keep at least one owner."),

  workspaceNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Workspace not found."),

  workspaceLimitReached: () =>
    new DomainError(ErrorCodes.RATE_LIMITED, "You have created the most workspaces allowed."),

  slugTaken: () => new DomainError(ErrorCodes.CONFLICT, "This slug is already taken."),

  memberNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Member not found."),

  memberChanged: () =>
    new DomainError(ErrorCodes.VERSION_CONFLICT, "The member was changed by someone else."),

  membershipChanged: () =>
    new DomainError(ErrorCodes.VERSION_CONFLICT, "The membership was changed by someone else."),

  alreadyMember: () =>
    new DomainError(ErrorCodes.CONFLICT, "This person is already a member of the workspace."),

  membershipWithoutAcceptedInvite: () =>
    new DomainError(
      ErrorCodes.INTERNAL,
      "A membership can only come from an invite accepted by the same user.",
    ),

  inviteNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Invite not found."),

  inviteRateLimited: () =>
    new DomainError(
      ErrorCodes.RATE_LIMITED,
      "This workspace has sent too many invites. Try again later.",
    ),

  openInviteExists: () =>
    new DomainError(ErrorCodes.CONFLICT, "An open invite for this email already exists."),

  openInviteConflict: () =>
    new DomainError(ErrorCodes.CONFLICT, "This email already has an open invite."),

  // Security: a used link answers like an unknown one (Q9), so it reveals nothing more.
  inviteLinkInvalid: () =>
    new DomainError(ErrorCodes.TOKEN_INVALID, "This invite link is not valid."),

  inviteExpired: () => new DomainError(ErrorCodes.INVITE_EXPIRED, "This invite has expired."),

  // Security: the message never names the invited address; the invite stays open (Q5).
  inviteForDifferentEmail: () =>
    new DomainError(
      ErrorCodes.FORBIDDEN,
      "This invite was sent to a different email address than the one you are signed in with.",
    ),

  inviteAlreadyAccepted: () =>
    new DomainError(ErrorCodes.CONFLICT, "This invite has already been accepted."),

  overrideReadsMembershipsOnly: () =>
    new DomainError(ErrorCodes.INTERNAL, "This test override only reads memberships."),

  workspaceNameInvalid: (rule: ErrorRule) => invalid("Workspace name is not valid.", "name", rule),

  slugInvalid: () =>
    invalid(
      "Slug must be 3 to 40 lowercase letters, digits or hyphens.",
      "slug",
      ErrorRules.PATTERN,
    ),

  timeZoneUnknown: () => invalid("Unknown time zone.", "time_zone", ErrorRules.IANA_NAME),

  roleUnknown: () => invalid("Unknown role.", "role", ErrorRules.ONE_OF),

  inviteRoleInvalid: () =>
    invalid("An invite can grant admin, approver or viewer.", "role", ErrorRules.ONE_OF),

  workspaceActionUnknown: () => invalid("Unknown workspace action.", "action", ErrorRules.ONE_OF),

  workspaceIdInvalid: () =>
    invalid("Workspace ID is not a valid UUID.", "workspace_id", ErrorRules.UUID),

  membershipIdInvalid: () =>
    invalid("Membership ID is not a valid UUID.", "membership_id", ErrorRules.UUID),

  inviteIdInvalid: () => invalid("Invite ID is not a valid UUID.", "invite_id", ErrorRules.UUID),
};
