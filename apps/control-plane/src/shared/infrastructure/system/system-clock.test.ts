import { afterEach, describe, expect, it, vi } from "vitest";
import { SystemClock } from "./system-clock.ts";

describe("SystemClock", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the current system time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-05-06T07:08:09.123Z"));

    expect(new SystemClock().now()).toEqual(new Date("2030-05-06T07:08:09.123Z"));
  });

  it("returns a new Date object on every call, so callers cannot change later results", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-05-06T07:08:09.123Z"));
    const clock = new SystemClock();

    const first = clock.now();
    first.setFullYear(1999);

    const second = clock.now();
    expect(second).not.toBe(first);
    expect(second).toEqual(new Date("2030-05-06T07:08:09.123Z"));
  });
});
