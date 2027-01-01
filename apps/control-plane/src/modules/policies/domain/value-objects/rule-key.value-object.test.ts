import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { RuleKey } from "./rule-key.value-object.ts";

describe("RuleKey", () => {
  it.each([
    ["an empty string", ""],
    ["one character", "a"],
    ["61 characters", "a".repeat(61)],
    ["upper case", "Block-drop"],
    ["an underscore", "block_drop"],
    ["a space", "block drop"],
    ["a trailing newline", "block-drop\n"],
    ["a non-ASCII letter", "bl\u00f6ck"],
  ])("refuses %s", (_label, raw) => {
    const error = thrownBy(() => RuleKey.create(raw));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.message).toBe(PoliciesErrors.ruleInvalid("ruleKey", ErrorRules.PATTERN).message);
    expect(error.details).toEqual([{ field: "ruleKey", rule: ErrorRules.PATTERN }]);
  });

  it("names the given field in the error", () => {
    const error = thrownBy(() => RuleKey.create("A", "rules.3.ruleKey"));

    expect(error.details).toEqual([{ field: "rules.3.ruleKey", rule: ErrorRules.PATTERN }]);
  });

  it.each(["ab", "block-drop-2", "a".repeat(60)])("accepts %s", (raw) => {
    expect(RuleKey.create(raw).value).toBe(raw);
  });

  it("compares by value", () => {
    expect(RuleKey.create("ab").equals(RuleKey.create("ab"))).toBe(true);
    expect(RuleKey.create("ab").equals(RuleKey.create("cd"))).toBe(false);
  });
});
