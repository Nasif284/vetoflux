import {
  DomainError,
  ErrorCodes,
  ErrorRules,
  type ErrorRule,
  type IErrorDetail,
} from "@vetoflux/errors";
import type { PolicyAnswerProblem } from "../enums/policy-answer-problem.enum.ts";

/** Its code is the only part of the answer that reaches the log. */
class PolicyAnswerError extends Error {
  override readonly name = "PolicyAnswerError";
  readonly code: PolicyAnswerProblem;

  constructor(code: PolicyAnswerProblem) {
    super("The policy engine gave an answer that cannot be trusted.");
    this.code = code;
  }
}

/** Null when the error is not about an answer that cannot be trusted. */
export function answerProblemOf(error: unknown): PolicyAnswerProblem | null {
  return error instanceof DomainError && error.cause instanceof PolicyAnswerError
    ? error.cause.code
    : null;
}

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

  noActivePolicy: () =>
    new DomainError(ErrorCodes.NOT_FOUND, "The workspace has no published policy."),

  draftNotValidated: () =>
    new DomainError(
      ErrorCodes.DRAFT_NOT_VALIDATED,
      "The policy draft must be validated before it can be published.",
    ),

  noEnabledRule: () =>
    new DomainError(ErrorCodes.RULE_INVALID, "The policy needs at least one enabled rule.", {
      details: [{ field: "rules", rule: ErrorRules.REQUIRED }],
    }),

  // Security: places and codes only, never a rule's text or the policy engine's message.
  rulesRefused: (details: readonly IErrorDetail[]) =>
    new DomainError(ErrorCodes.RULE_INVALID, "The policy has rules that are not valid.", {
      details,
    }),

  draftChangedDuringValidation: () =>
    new DomainError(
      ErrorCodes.VERSION_CONFLICT,
      "The policy draft was changed during the validation. Validate it again.",
    ),

  validationRateLimited: (retryAfterSeconds: number) =>
    new DomainError(ErrorCodes.RATE_LIMITED, "Too many validations. Try again in a moment.", {
      retryAfterSeconds,
    }),

  policyEngineUnavailable: (cause?: unknown) =>
    new DomainError(
      ErrorCodes.DEPENDENCY_UNAVAILABLE,
      "The policy could not be checked. Try again in a moment.",
      { cause },
    ),

  policyAnswerInvalid: (problem: PolicyAnswerProblem) =>
    PoliciesErrors.policyEngineUnavailable(new PolicyAnswerError(problem)),

  validationTooSlow: (cause?: unknown) =>
    new DomainError(
      ErrorCodes.DEPENDENCY_UNAVAILABLE,
      "The rules were not checked in time. Try again, or use fewer or simpler rules.",
      { cause },
    ),

  notADraft: () => new DomainError(ErrorCodes.INTERNAL, "The policy version is not a draft."),
};
