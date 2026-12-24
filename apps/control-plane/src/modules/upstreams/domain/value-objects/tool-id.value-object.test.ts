import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ToolId } from "./tool-id.value-object.ts";

const UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90";

describe("ToolId", () => {
  it.each([
    ["an empty string", ""],
    ["a non-uuid", "not-a-uuid"],
    ["a uuid with a trailing character", `${UUID}x`],
    ["a uuid with a leading space", ` ${UUID}`],
  ])("ToolId refuses %s", (_label, raw) => {
    try {
      ToolId.create(raw);
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      if (!isDomainError(error)) return;
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: "toolId", rule: ErrorRules.UUID }]);
      return;
    }
    throw new Error("expected the call to throw");
  });

  it("ToolId lower-cases a valid uuid", () => {
    expect(ToolId.create(UUID.toUpperCase()).value).toBe(UUID);
  });

  it("ToolId equals compares the value", () => {
    expect(ToolId.create(UUID).equals(ToolId.create(UUID.toUpperCase()))).toBe(true);
    expect(ToolId.create(UUID).equals(ToolId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91"))).toBe(
      false,
    );
  });
});
