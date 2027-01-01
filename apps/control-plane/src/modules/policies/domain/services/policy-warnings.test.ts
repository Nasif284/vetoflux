import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { PolicyRule } from "../entities/policy-rule.entity.ts";
import { PolicyWarnings } from "../enums/policy-warning.enum.ts";
import { RuleActions, type RuleAction } from "../enums/rule-action.enum.ts";
import { policyWarnings } from "./policy-warnings.ts";

function rules(...actions: [string, RuleAction][]): PolicyRule[] {
  return actions.map(([ruleKey, action], index) =>
    PolicyRule.create({
      ...aRuleInput({
        ruleKey,
        action,
        ...(action === RuleActions.REQUIRE_APPROVAL ? { approvalRoute: "db-owners" } : {}),
      }),
      id: `0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f${String(10 + index)}`,
    }),
  );
}

const noEnforcingRule = { code: PolicyWarnings.NO_ENFORCING_RULE, ruleKey: null };

function approvals(ruleKey: string) {
  return { code: PolicyWarnings.APPROVALS_NOT_AVAILABLE, ruleKey };
}

describe("policyWarnings", () => {
  it.each<[string, RuleAction[]]>([
    ["log_only", [RuleActions.LOG_ONLY]],
    ["allow", [RuleActions.ALLOW]],
    ["a mix of both", [RuleActions.ALLOW, RuleActions.LOG_ONLY, RuleActions.ALLOW]],
  ])("warns once that no rule can block when every rule is %s", (_label, actions) => {
    const enabled = rules(
      ...actions.map((action, index): [string, RuleAction] => [`r-${String(index)}`, action]),
    );

    expect(policyWarnings(enabled)).toEqual([noEnforcingRule]);
  });

  it("warns once per rule that needs approval, in the given order", () => {
    const enabled = rules(
      ["zulu", RuleActions.REQUIRE_APPROVAL],
      ["allowed", RuleActions.ALLOW],
      ["alpha", RuleActions.REQUIRE_APPROVAL],
    );

    expect(policyWarnings(enabled)).toEqual([approvals("zulu"), approvals("alpha")]);
  });

  it("has nothing to warn about when a rule blocks and none needs approval", () => {
    const enabled = rules(["aa", RuleActions.LOG_ONLY], ["bb", RuleActions.BLOCK]);

    expect(policyWarnings(enabled)).toEqual([]);
  });
});
