/** Why S2 refuses a rule. */
export const RuleProblems = Object.freeze({
  SYNTAX: "syntax",
  UNKNOWN_FIELD: "unknown_field",
  UNKNOWN_FUNCTION: "unknown_function",
  NOT_BOOLEAN: "not_boolean",
  TOO_COMPLEX: "too_complex",
  DUPLICATE_KEY: "duplicate_key",
  INVALID_RULE: "invalid_rule",
  BUNDLE_TOO_LARGE: "bundle_too_large",
} as const);

export type RuleProblem = (typeof RuleProblems)[keyof typeof RuleProblems];

export const RULE_PROBLEM_VALUES: readonly RuleProblem[] = Object.freeze(
  Object.values(RuleProblems),
);
