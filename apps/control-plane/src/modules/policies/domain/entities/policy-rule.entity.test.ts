import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import type { IPolicyRuleInput } from "../../application/ports/use-cases/update-draft.use-case.port.ts";
import { RuleActions } from "../enums/rule-action.enum.ts";
import { PolicyRule } from "./policy-rule.entity.ts";

const ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10";
const OTHER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f11";
const TEMPLATE_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f20";

function rule(overrides: Partial<IPolicyRuleInput> = {}): PolicyRule {
  return PolicyRule.create({ id: ID, ...aRuleInput(overrides) });
}

const FULL: Partial<IPolicyRuleInput> = {
  description: "Stops destructive statements.",
  action: RuleActions.REQUIRE_APPROVAL,
  approvalRoute: "db-owners",
  agentMessage: "Ask a person first.",
  templateId: TEMPLATE_ID,
};

describe("PolicyRule: refusals", () => {
  it.each<[string, Partial<IPolicyRuleInput>, string, string]>([
    ["a bad key", { ruleKey: "A" }, "ruleKey", ErrorRules.PATTERN],
    ["an empty name", { name: "" }, "name", ErrorRules.LENGTH],
    ["a blank name", { name: "  " }, "name", ErrorRules.LENGTH],
    ["a lone surrogate in the name", { name: "a\uD800" }, "name", ErrorRules.NO_CONTROL_CHARACTERS],
    [
      "a lone surrogate in the description",
      { description: "a\uD800" },
      "description",
      ErrorRules.NO_CONTROL_CHARACTERS,
    ],
    ["a name of 101 characters", { name: "a".repeat(101) }, "name", ErrorRules.LENGTH],
    ["a newline in the name", { name: "a\nb" }, "name", ErrorRules.NO_CONTROL_CHARACTERS],
    ["a tab in the name", { name: "a\tb" }, "name", ErrorRules.NO_CONTROL_CHARACTERS],
    ["a separator in the name", { name: "a\u2028b" }, "name", ErrorRules.NO_CONTROL_CHARACTERS],
    ["a bidi override in the name", { name: "a\u202Eb" }, "name", ErrorRules.NO_CONTROL_CHARACTERS],
    ["an empty description", { description: "" }, "description", ErrorRules.LENGTH],
    [
      "a description of 1001 characters",
      { description: "a".repeat(1001) },
      "description",
      ErrorRules.LENGTH,
    ],
    [
      "a NUL in the description",
      { description: "a\u0000b" },
      "description",
      ErrorRules.NO_CONTROL_CHARACTERS,
    ],
    [
      "a bidi override in the description",
      { description: "a\u202Eb" },
      "description",
      ErrorRules.NO_CONTROL_CHARACTERS,
    ],
    ["a negative priority", { priority: -1 }, "priority", ErrorRules.RANGE],
    ["a priority of 10001", { priority: 10_001 }, "priority", ErrorRules.RANGE],
    ["a fractional priority", { priority: 1.5 }, "priority", ErrorRules.RANGE],
    ["a priority that is not a number", { priority: Number.NaN }, "priority", ErrorRules.RANGE],
    ["an empty expression", { expression: "" }, "expression", ErrorRules.LENGTH],
    ["an empty agent message", { agentMessage: "" }, "agentMessage", ErrorRules.LENGTH],
    ["a template id that is no UUID", { templateId: "x" }, "templateId", ErrorRules.UUID],
    [
      "a bad approval route",
      { action: RuleActions.REQUIRE_APPROVAL, approvalRoute: "A B" },
      "approvalRoute",
      ErrorRules.PATTERN,
    ],
  ])("refuses %s, naming the field with and without a path", (_label, overrides, field, broken) => {
    const bare = thrownBy(() => rule(overrides));
    const placed = thrownBy(() =>
      PolicyRule.create({ id: ID, ...aRuleInput(overrides) }, "rules.3"),
    );

    expect(bare.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(bare.details).toEqual([{ field, rule: broken }]);
    expect(placed.details).toEqual([{ field: `rules.3.${field}`, rule: broken }]);
  });

  it("refuses a route on a rule that needs no approval, and require_approval without a route", () => {
    for (const action of [RuleActions.ALLOW, RuleActions.BLOCK, RuleActions.LOG_ONLY]) {
      const error = thrownBy(() => rule({ action, approvalRoute: "db-owners" }));
      expect(error.details).toEqual([{ field: "approvalRoute", rule: ErrorRules.NOT_ALLOWED }]);
    }

    const missing = thrownBy(() => rule({ action: RuleActions.REQUIRE_APPROVAL }));

    expect(missing.details).toEqual([{ field: "approvalRoute", rule: ErrorRules.REQUIRED }]);
  });
});

describe("PolicyRule: content", () => {
  it("exposes every field it was created with", () => {
    const created = rule(FULL);

    expect(created.id).toBe(ID);
    expect(created.key.value).toBe("block-drop");
    expect(created.name).toBe("Block DROP");
    expect(created.description).toBe("Stops destructive statements.");
    expect(created.priority).toBe(100);
    expect(created.expression.value).toBe('tool.name == "run_query"');
    expect(created.action).toBe(RuleActions.REQUIRE_APPROVAL);
    expect(created.approvalRoute?.value).toBe("db-owners");
    expect(created.agentMessage?.value).toBe("Ask a person first.");
    expect(created.templateId?.value).toBe(TEMPLATE_ID);
    expect(created.isEnabled).toBe(true);
  });

  it("holds null for what was not given", () => {
    const created = rule();

    expect(created.description).toBeNull();
    expect(created.approvalRoute).toBeNull();
    expect(created.agentMessage).toBeNull();
    expect(created.templateId).toBeNull();
  });

  it.each([0, 10_000])("accepts priority %s", (priority) => {
    expect(rule({ priority }).priority).toBe(priority);
  });

  it("accepts a 100 emoji name and a description with newlines and tabs", () => {
    expect(rule({ name: "\u{1F600}".repeat(100) }).name).toBe("\u{1F600}".repeat(100));
    expect(rule({ description: "one\n\ttwo" }).description).toBe("one\n\ttwo");
  });

  it("copies everything but the id", () => {
    const original = rule(FULL);

    const copy = original.copyAs(OTHER_ID);

    expect(copy.id).toBe(OTHER_ID);
    expect(original.id).toBe(ID);
    expect(copy.hasSameContent(original)).toBe(true);
    expect(copy.templateId?.value).toBe(TEMPLATE_ID);
  });

  it.each<[string, Partial<IPolicyRuleInput>]>([
    ["key", { ruleKey: "other-key" }],
    ["name", { name: "Other" }],
    ["description", { description: "Other" }],
    ["priority", { priority: 1 }],
    ["expression", { expression: "true" }],
    ["approval route", { approvalRoute: "payments" }],
    ["action", { action: RuleActions.BLOCK, approvalRoute: undefined }],
    ["agent message", { agentMessage: "Other" }],
    ["template", { templateId: OTHER_ID }],
    ["switch", { isEnabled: false }],
  ])("sees a different %s as different content", (_label, change) => {
    const changed = { ...FULL, ...change };

    expect(rule(FULL).hasSameContent(rule(changed))).toBe(false);
  });
});
