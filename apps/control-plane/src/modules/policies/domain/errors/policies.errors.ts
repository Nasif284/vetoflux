import { DomainError, ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";

function invalid(message: string, field: string, rule: ErrorRule): DomainError {
  return new DomainError(ErrorCodes.VALIDATION_FAILED, message, { details: [{ field, rule }] });
}

export const PoliciesErrors = {
  versionIdInvalid: () =>
    invalid("Policy version ID is not a valid UUID.", "policyVersionId", ErrorRules.UUID),

  versionNoInvalid: () =>
    invalid("Version number must be a whole number from 1.", "versionNo", ErrorRules.RANGE),

  changeNoteInvalid: (rule: ErrorRule) =>
    invalid("The change note must have 1 to 1000 characters.", "changeNote", rule),

  tooManyRules: () => invalid("A policy can have at most 500 rules.", "rules", ErrorRules.LENGTH),

  // Security: names the field only, because a rule's text can hold customer names or limits.
  ruleInvalid: (field: string, rule: ErrorRule) =>
    invalid("A policy rule is not valid.", field, rule),

  draftNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "The workspace has no policy draft."),

  // Security: one answer for unknown numbers and for drafts, which cannot be copied.
  versionNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Policy version not found."),

  draftExists: () =>
    new DomainError(ErrorCodes.DRAFT_EXISTS, "The workspace already has a policy draft."),

  versionConflict: () =>
    new DomainError(ErrorCodes.VERSION_CONFLICT, "The policy draft was changed by someone else."),

  notADraft: () => new DomainError(ErrorCodes.INTERNAL, "The policy version is not a draft."),
};
