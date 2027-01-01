import type { IPolicyRule } from "../interfaces/policies.interfaces.ts";

export function sortRules(rules: readonly IPolicyRule[]): IPolicyRule[] {
  return [...rules].sort((left, right) =>
    left.priority !== right.priority
      ? left.priority - right.priority
      : left.ruleKey.localeCompare(right.ruleKey),
  );
}
