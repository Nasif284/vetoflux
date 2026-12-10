import { describe, expect, it } from "vitest";
import { EMAIL_MAX_ATTEMPTS, RetryPolicy } from "./retry-policy.ts";

const NOW = new Date("2026-12-08T10:00:00Z");
const MINUTE_MS = 60 * 1000;

describe("RetryPolicy", () => {
  it("allows eight attempts", () => {
    expect(EMAIL_MAX_ATTEMPTS).toBe(8);
  });

  it.each([0, -1, 1.5, Number.NaN])("throws for the invalid attempt count %s", (attempts) => {
    expect(() => new RetryPolicy().nextAttemptAt(attempts, NOW)).toThrow();
  });

  it("gives up after the eighth attempt", () => {
    expect(new RetryPolicy().nextAttemptAt(8, NOW)).toBeNull();
  });

  it("keeps giving up beyond the eighth attempt", () => {
    expect(new RetryPolicy().nextAttemptAt(9, NOW)).toBeNull();
  });

  it.each([
    [1, 1],
    [2, 2],
    [3, 4],
    [4, 8],
    [5, 16],
    [6, 32],
    [7, 64],
  ])("after attempt %i waits %i minutes", (attempts, minutes) => {
    const next = new RetryPolicy().nextAttemptAt(attempts, NOW);
    expect(next?.getTime()).toBe(NOW.getTime() + minutes * MINUTE_MS);
  });

  it("does not change the date it is given", () => {
    const now = new Date(NOW.getTime());
    new RetryPolicy().nextAttemptAt(1, now);
    expect(now.getTime()).toBe(NOW.getTime());
  });
});
