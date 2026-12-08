import { describe, expect, it } from "vitest";
import { LockoutPolicy } from "./lockout-policy.ts";

describe("LockoutPolicy", () => {
  it("defaults to 5 failures and a 15-minute lock", () => {
    const policy = new LockoutPolicy();
    expect(policy.maxFailures).toBe(5);
    expect(policy.lockMinutes).toBe(15);
  });

  it("does not lock at 4 failures", () => {
    expect(new LockoutPolicy().shouldLock(4)).toBe(false);
  });

  it("locks at 5 failures", () => {
    expect(new LockoutPolicy().shouldLock(5)).toBe(true);
  });

  it("locks above the maximum too", () => {
    expect(new LockoutPolicy().shouldLock(9)).toBe(true);
  });

  it("does not lock at 0 failures", () => {
    expect(new LockoutPolicy().shouldLock(0)).toBe(false);
  });

  it("locks until exactly 15 minutes after now", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(new LockoutPolicy().lockedUntil(now).toISOString()).toBe("2026-12-08T10:15:00.000Z");
  });

  it("does not mutate the date it is given", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    const result = new LockoutPolicy().lockedUntil(now);
    expect(now.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(result).not.toBe(now);
  });

  it("respects custom options", () => {
    const policy = new LockoutPolicy({ maxFailures: 3, lockMinutes: 30 });
    expect(policy.maxFailures).toBe(3);
    expect(policy.lockMinutes).toBe(30);
    expect(policy.shouldLock(2)).toBe(false);
    expect(policy.shouldLock(3)).toBe(true);
    expect(policy.lockedUntil(new Date("2026-12-08T10:00:00Z")).toISOString()).toBe(
      "2026-12-08T10:30:00.000Z",
    );
  });

  it("keeps the default for an option that is not given", () => {
    const policy = new LockoutPolicy({ maxFailures: 3 });
    expect(policy.maxFailures).toBe(3);
    expect(policy.lockMinutes).toBe(15);
  });
});
