import { ErrorRules } from "@vetoflux/errors";
import type { PolicyRule } from "../entities/policy-rule.entity.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";

// S2 refuses a larger policy.
const MAX_RULES = 500;

// By code unit, as S2 orders them; localeCompare would order hyphens differently.
function byPriorityThenKey(a: PolicyRule, b: PolicyRule): number {
  if (a.priority !== b.priority) {
    return a.priority - b.priority;
  }
  return a.key.value < b.key.value ? -1 : 1;
}

/** All rules of one version, by priority, then key. */
export class RuleSet {
  readonly rules: readonly PolicyRule[];

  private constructor(rules: readonly PolicyRule[]) {
    this.rules = rules;
  }

  static create(rules: readonly PolicyRule[]): RuleSet {
    if (rules.length > MAX_RULES) {
      throw PoliciesErrors.tooManyRules();
    }
    const seen = new Set<string>();
    for (const [index, rule] of rules.entries()) {
      if (seen.has(rule.key.value)) {
        throw PoliciesErrors.ruleInvalid(`rules.${String(index)}.ruleKey`, ErrorRules.UNIQUE);
      }
      seen.add(rule.key.value);
    }
    return new RuleSet(Object.freeze([...rules].sort(byPriorityThenKey)));
  }

  equals(other: RuleSet): boolean {
    return (
      this.rules.length === other.rules.length &&
      this.rules.every((rule, index) => {
        const counterpart = other.rules[index];
        return counterpart !== undefined && rule.hasSameContent(counterpart);
      })
    );
  }
}
