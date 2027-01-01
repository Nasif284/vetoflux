import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { RuleTemplateId } from "./rule-template-id.value-object.ts";

const V4 = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
const V7 = "01890a5d-ac96-774b-bcce-b302099a8057";

describe("RuleTemplateId", () => {
  it.each([
    ["an empty string", ""],
    ["text that is not a UUID", "not-a-uuid"],
    ["a UUID with surrounding spaces", ` ${V4} `],
    ["the nil UUID", "00000000-0000-0000-0000-000000000000"],
  ])("refuses %s", (_label, raw) => {
    const error = thrownBy(() => RuleTemplateId.create(raw));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "templateId", rule: ErrorRules.UUID }]);
  });

  it("names the given field in the error", () => {
    const error = thrownBy(() => RuleTemplateId.create("x", "rules.3.templateId"));

    expect(error.details).toEqual([{ field: "rules.3.templateId", rule: ErrorRules.UUID }]);
  });

  it("stores the value in lower case and equals the same id", () => {
    expect(RuleTemplateId.create(V4.toUpperCase()).value).toBe(V4);
    expect(RuleTemplateId.create(V4).equals(RuleTemplateId.create(V4))).toBe(true);
    expect(RuleTemplateId.create(V4).equals(RuleTemplateId.create(V7))).toBe(false);
  });
});
