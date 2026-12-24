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

describe("upstream connection and tool review codes", () => {
  it.each([
    ["VF_UPSTREAM_UNREACHABLE", 422, true],
    ["VF_CREDENTIAL_REJECTED", 422, false],
    ["VF_UPSTREAM_INVALID_RESPONSE", 422, false],
    ["VF_ALREADY_REVIEWED", 409, false],
  ])("%s answers %i, retryable %s", (code, httpStatus, retryable) => {
    expect(Object.entries(ERROR_CODES)).toContainEqual([
      code,
      expect.objectContaining({ httpStatus, retryable }),
    ]);
  });
});

describe("ErrorRules", () => {
  it("has a rule for a grant that names a tool the upstream does not have", () => {
    expect(Object.values(ErrorRules)).toContain("unknown_tool");
  });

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
