import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { ApprovalRoute } from "./approval-route.value-object.ts";

describe("ApprovalRoute", () => {
  it.each([
    ["an empty string", ""],
    ["one character", "a"],
    ["41 characters", "a".repeat(41)],
    ["upper case", "Db-owners"],
    ["an underscore", "db_owners"],
    ["a space", "db owners"],
    ["a trailing newline", "db-owners\n"],
    ["a non-ASCII letter", "d\u00fc"],
  ])("refuses %s", (_label, raw) => {
    const error = thrownBy(() => ApprovalRoute.create(raw));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.message).toBe(
      PoliciesErrors.ruleInvalid("approvalRoute", ErrorRules.PATTERN).message,
    );
    expect(error.details).toEqual([{ field: "approvalRoute", rule: ErrorRules.PATTERN }]);
  });

  it("names the given field in the error", () => {
    const error = thrownBy(() => ApprovalRoute.create("A", "rules.3.approvalRoute"));

    expect(error.details).toEqual([{ field: "rules.3.approvalRoute", rule: ErrorRules.PATTERN }]);
  });

  it.each(["ab", "db-owners-2", "a".repeat(40)])("accepts %s", (raw) => {
    expect(ApprovalRoute.create(raw).value).toBe(raw);
  });

  it("compares by value", () => {
    expect(ApprovalRoute.create("ab").equals(ApprovalRoute.create("ab"))).toBe(true);
    expect(ApprovalRoute.create("ab").equals(ApprovalRoute.create("cd"))).toBe(false);
  });
});
