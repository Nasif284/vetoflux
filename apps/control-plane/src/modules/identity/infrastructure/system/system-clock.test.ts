import { describe, expect, it } from "vitest";
import { SystemClock } from "./system-clock.ts";

describe("SystemClock", () => {
  it("returns the current time", () => {
    const before = Date.now();
    const now = new SystemClock().now().getTime();
    const after = Date.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });

  it("returns a new Date each call, so changing one does not change the next", () => {
    const clock = new SystemClock();
    const first = clock.now();
    first.setFullYear(1970);
    const second = clock.now();
    expect(second).not.toBe(first);
    expect(second.getFullYear()).toBeGreaterThan(2000);
  });
});
