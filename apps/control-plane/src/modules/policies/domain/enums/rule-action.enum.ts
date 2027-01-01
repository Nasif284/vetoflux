export const RuleActions = Object.freeze({
  ALLOW: "allow",
  BLOCK: "block",
  REQUIRE_APPROVAL: "require_approval",
  LOG_ONLY: "log_only",
} as const);

export type RuleAction = (typeof RuleActions)[keyof typeof RuleActions];

export const RULE_ACTION_VALUES: readonly RuleAction[] = Object.freeze(Object.values(RuleActions));
