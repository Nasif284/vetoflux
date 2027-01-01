/** Why an answer of S2 is not trusted. Written to the log, never to a client. */
export const PolicyAnswerProblems = Object.freeze({
  VALID_WITH_ERRORS: "valid_with_errors",
  INVALID_WITHOUT_ERRORS: "invalid_without_errors",
  UNKNOWN_CODE: "unknown_code",
  UNKNOWN_RULE: "unknown_rule",
  BUNDLE_SIZE: "bundle_size",
  BUNDLE_HASH: "bundle_hash",
  BUNDLE_UNREADABLE: "bundle_unreadable",
  BUNDLE_FOREIGN: "bundle_foreign",
} as const);

export type PolicyAnswerProblem = (typeof PolicyAnswerProblems)[keyof typeof PolicyAnswerProblems];

export const POLICY_ANSWER_PROBLEM_VALUES: readonly PolicyAnswerProblem[] = Object.freeze(
  Object.values(PolicyAnswerProblems),
);
