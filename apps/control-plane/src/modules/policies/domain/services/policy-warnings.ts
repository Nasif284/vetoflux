import type { PolicyRule } from "../entities/policy-rule.entity.ts";
import { PolicyWarnings, type PolicyWarning } from "../enums/policy-warning.enum.ts";
import { RuleActions, type RuleAction } from "../enums/rule-action.enum.ts";

const NEVER_BLOCKS: readonly RuleAction[] = [RuleActions.ALLOW, RuleActions.LOG_ONLY];

export interface IPolicyWarning {
  code: PolicyWarning;
  /** Null when the warning is about the whole policy. */
  ruleKey: string | null;
}

/** The warnings S2 cannot give, for the enabled rules of a policy. */
export function policyWarnings(enabled: readonly PolicyRule[]): IPolicyWarning[] {
  if (enabled.every((rule) => NEVER_BLOCKS.includes(rule.action))) {
    return [{ code: PolicyWarnings.NO_ENFORCING_RULE, ruleKey: null }];
  }
  return enabled
    .filter((rule) => rule.action === RuleActions.REQUIRE_APPROVAL)
    .map((rule) => ({ code: PolicyWarnings.APPROVALS_NOT_AVAILABLE, ruleKey: rule.key.value }));
}
