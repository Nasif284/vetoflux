/** The first three come from S2, the others from S4. */
export const PolicyWarnings = Object.freeze({
  UNGUARDED_ARGUMENT: "unguarded_argument",
  ALLOW_HAS_NO_EFFECT: "allow_has_no_effect",
  IMPOSSIBLE_VALUE: "impossible_value",
  NO_ENFORCING_RULE: "no_enforcing_rule",
  APPROVALS_NOT_AVAILABLE: "approvals_not_available",
} as const);

export type PolicyWarning = (typeof PolicyWarnings)[keyof typeof PolicyWarnings];

export const POLICY_WARNING_VALUES: readonly PolicyWarning[] = Object.freeze(
  Object.values(PolicyWarnings),
);
