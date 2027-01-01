import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import type { IPolicyRuleInput } from "../../application/ports/use-cases/update-draft.use-case.port.ts";
import { PolicyRule } from "../entities/policy-rule.entity.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { RuleSet } from "./rule-set.ts";

let issued = 0;

function rule(overrides: Partial<IPolicyRuleInput> = {}): PolicyRule {
  issued += 1;
  const id = `0193a5e0-2222-7000-8000-${issued.toString(16).padStart(12, "0")}`;
  return PolicyRule.create({ id, ...aRuleInput(overrides) });
}

function many(count: number): PolicyRule[] {
  return Array.from({ length: count }, (_unused, index) =>
    rule({ ruleKey: `rule-${String(index)}` }),
  );
}

describe("RuleSet", () => {
  it("refuses 501 rules", () => {
    const rules = many(501);

    const error = thrownBy(() => RuleSet.create(rules));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.message).toBe(PoliciesErrors.tooManyRules().message);
    expect(error.details).toEqual([{ field: "rules", rule: ErrorRules.LENGTH }]);
  });

  it("refuses a repeated key, naming the second rule that has it", () => {
    const rules = [rule({ ruleKey: "aa" }), rule({ ruleKey: "bb" }), rule({ ruleKey: "aa" })];

    const error = thrownBy(() => RuleSet.create(rules));

    expect(error.details).toEqual([{ field: "rules.2.ruleKey", rule: ErrorRules.UNIQUE }]);
  });

  it("accepts 500 rules and an empty set", () => {
    expect(RuleSet.create(many(500)).rules).toHaveLength(500);
    expect(RuleSet.create([]).rules).toEqual([]);
  });

  it("sorts by priority, then by key in code unit order", () => {
    const set = RuleSet.create([
      rule({ ruleKey: "zz", priority: 1 }),
      rule({ ruleKey: "aa", priority: 2 }),
      rule({ ruleKey: "a1", priority: 2 }),
      rule({ ruleKey: "a-z", priority: 2 }),
    ]);

    expect(set.rules.map((item) => item.key.value)).toEqual(["zz", "a-z", "a1", "aa"]);
  });

  it("equals the same content in any order, whatever the ids", () => {
    const first = RuleSet.create([rule({ ruleKey: "aa" }), rule({ ruleKey: "bb" })]);
    const second = RuleSet.create([rule({ ruleKey: "bb" }), rule({ ruleKey: "aa" })]);

    expect(first.equals(second)).toBe(true);
  });

  it("does not equal a set with a changed, added or removed rule", () => {
    const base = RuleSet.create([rule({ ruleKey: "aa" }), rule({ ruleKey: "bb" })]);
    const changed = RuleSet.create([
      rule({ ruleKey: "aa" }),
      rule({ ruleKey: "bb", isEnabled: false }),
    ]);
    const added = RuleSet.create([...base.rules, rule({ ruleKey: "cc" })]);
    const removed = RuleSet.create([rule({ ruleKey: "aa" })]);

    expect(base.equals(changed)).toBe(false);
    expect(base.equals(added)).toBe(false);
    expect(base.equals(removed)).toBe(false);
  });
});
