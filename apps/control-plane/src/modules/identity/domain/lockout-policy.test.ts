import { describe, expect, it } from "vitest";
import { LOCKOUT_POLICY } from "./lockout-policy.ts";

describe("LOCKOUT_POLICY", () => {
  it("locks after 5 failed logins", () => {
    expect(LOCKOUT_POLICY.maxFailedLogins).toBe(5);
  });

  it("locks for 15 minutes, which is 900000 ms", () => {
    expect(LOCKOUT_POLICY.lockoutMs).toBe(900_000);
  });

  it("is frozen so no code can loosen it at runtime", () => {
    expect(Object.isFrozen(LOCKOUT_POLICY)).toBe(true);
  });
});
