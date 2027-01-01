import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import {
  UNSAFE_CHARACTERS,
  UNSAFE_IN_EXPRESSIONS,
} from "../../../../../test/unit/unsafe-characters.ts";
import { RuleExpression } from "./rule-expression.value-object.ts";

describe("RuleExpression", () => {
  it.each([
    ["an empty string", ""],
    ["only spaces, tabs and line breaks", "  \t\r\n "],
    ["4097 bytes", "a".repeat(4097)],
    ["4097 bytes in fewer characters", `${"\u00e9".repeat(2048)}a`],
    ["too long and with a control character", `\u0000${"a".repeat(4096)}`],
  ])("refuses %s", (_label, raw) => {
    const error = thrownBy(() => RuleExpression.create(raw));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "expression", rule: ErrorRules.LENGTH }]);
  });

  it.each([...UNSAFE_CHARACTERS, ...UNSAFE_IN_EXPRESSIONS])("refuses %s", (_label, character) => {
    const error = thrownBy(() => RuleExpression.create(`tool.name == "a${character}"`));

    expect(error.details).toEqual([
      { field: "expression", rule: ErrorRules.NO_CONTROL_CHARACTERS },
    ]);
  });

  it("names the given field and never repeats the expression in the error", () => {
    const error = thrownBy(() =>
      RuleExpression.create("acme-customer\u0000", "rules.3.expression"),
    );

    expect(error.details).toEqual([
      { field: "rules.3.expression", rule: ErrorRules.NO_CONTROL_CHARACTERS },
    ]);
    expect(error.message).not.toContain("acme-customer");
  });

  it.each([
    ["4096 bytes", "a".repeat(4096)],
    ["4096 bytes of two-byte characters", "\u00e9".repeat(2048)],
    ["a surrogate pair", 'args.text == "\u{1F600}"'],
  ])("accepts %s", (_label, raw) => {
    expect(RuleExpression.create(raw).value).toBe(raw);
  });

  it("accepts a hidden character written as an escape, which a reviewer can see", () => {
    const raw = String.raw`args.text == "a\u200bb"`;

    expect(RuleExpression.create(raw).value).toBe(raw);
  });

  it("stores newlines, carriage returns, tabs and outer spaces unchanged", () => {
    const raw = "  tool.writes_data &&\r\n\tpii.found\n";

    expect(RuleExpression.create(raw).value).toBe(raw);
  });

  it("compares by the exact text", () => {
    expect(RuleExpression.create("true").equals(RuleExpression.create("true"))).toBe(true);
    expect(RuleExpression.create("true").equals(RuleExpression.create("true "))).toBe(false);
  });
});
