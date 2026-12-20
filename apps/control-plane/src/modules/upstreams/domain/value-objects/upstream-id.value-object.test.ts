import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UpstreamId } from "./upstream-id.value-object.ts";

const UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90";

describe("UpstreamId", () => {
  it.each([
    ["an empty string", ""],
    ["a non-uuid", "not-a-uuid"],
    ["a uuid with a trailing character", `${UUID}x`],
    ["a uuid with a leading space", ` ${UUID}`],
  ])("UpstreamId refuses %s", (_label, raw) => {
    try {
      UpstreamId.create(raw);
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      if (!isDomainError(error)) return;
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: "upstreamId", rule: ErrorRules.UUID }]);
      return;
    }
    throw new Error("expected the call to throw");
  });

  it("UpstreamId lower-cases a valid uuid", () => {
    expect(UpstreamId.create(UUID.toUpperCase()).value).toBe(UUID);
  });

  it("UpstreamId equals compares the value", () => {
    expect(UpstreamId.create(UUID).equals(UpstreamId.create(UUID.toUpperCase()))).toBe(true);
    expect(
      UpstreamId.create(UUID).equals(UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91")),
    ).toBe(false);
  });
});
