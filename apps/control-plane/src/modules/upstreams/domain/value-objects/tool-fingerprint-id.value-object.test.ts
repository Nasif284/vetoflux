import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ToolFingerprintId } from "./tool-fingerprint-id.value-object.ts";

const UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90";

describe("ToolFingerprintId", () => {
  it.each([
    ["an empty string", ""],
    ["a non-uuid", "not-a-uuid"],
    ["a uuid with a trailing character", `${UUID}x`],
    ["a uuid with a leading space", ` ${UUID}`],
  ])("ToolFingerprintId refuses %s", (_label, raw) => {
    try {
      ToolFingerprintId.create(raw);
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      if (!isDomainError(error)) return;
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: "fingerprintId", rule: ErrorRules.UUID }]);
      return;
    }
    throw new Error("expected the call to throw");
  });

  it("ToolFingerprintId lower-cases a valid uuid", () => {
    expect(ToolFingerprintId.create(UUID.toUpperCase()).value).toBe(UUID);
  });

  it("ToolFingerprintId equals compares the value", () => {
    expect(
      ToolFingerprintId.create(UUID).equals(ToolFingerprintId.create(UUID.toUpperCase())),
    ).toBe(true);
    expect(
      ToolFingerprintId.create(UUID).equals(
        ToolFingerprintId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91"),
      ),
    ).toBe(false);
  });
});
