import type { IPolicyRule } from "../interfaces/policies.interfaces.ts";

/** By priority, then key by code unit: the order in which S4 numbers the rules in its errors. */
export function compareRuleOrder(left: IPolicyRule, right: IPolicyRule): number {
  if (left.priority !== right.priority) {
    return left.priority - right.priority;
  }
  if (left.ruleKey === right.ruleKey) {
    return 0;
  }
  return left.ruleKey < right.ruleKey ? -1 : 1;
}

export function sortRules(rules: readonly IPolicyRule[]): IPolicyRule[] {
  return [...rules].sort(compareRuleOrder);
}
