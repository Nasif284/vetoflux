import { describe, expect, it } from "vitest";
import { ERROR_CODES, ErrorCodes, ErrorRules } from "./index.ts";

describe("ErrorCodes", () => {
  it("names every catalog code, and only catalog codes", () => {
    expect(Object.values(ErrorCodes).sort()).toStrictEqual(Object.keys(ERROR_CODES).sort());
  });

  it("each name is its code without the VF_ prefix", () => {
    for (const [name, code] of Object.entries(ErrorCodes)) {
      expect(code).toBe(`VF_${name}`);
    }
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(ErrorCodes)).toBe(true);
  });
});

describe("ErrorRules", () => {
  it("each rule is snake_case and unique", () => {
    const rules = Object.values(ErrorRules);
    for (const rule of rules) {
      expect(rule).toMatch(/^[a-z][a-z0-9_]*$/);
    }
    expect(new Set(rules).size).toBe(rules.length);
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(ErrorRules)).toBe(true);
  });
});
