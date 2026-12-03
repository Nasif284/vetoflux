import { describe, expect, it } from "vitest";
import { FixedClock } from "./fixed-clock.ts";

const START = new Date("2026-12-03T10:00:00.000Z");

describe("FixedClock", () => {
  it("returns the start time", () => {
    expect(new FixedClock(START).now()).toEqual(START);
  });

  it("returns a copy, so changing it does not move the clock", () => {
    const clock = new FixedClock(START);
    clock.now().setTime(0);
    expect(clock.now()).toEqual(START);
  });

  it("is not moved by changing the start date it was given", () => {
    const start = new Date(START);
    const clock = new FixedClock(start);
    start.setTime(0);
    expect(clock.now()).toEqual(START);
  });

  it("advances by milliseconds", () => {
    const clock = new FixedClock(START);
    clock.advance(1500);
    expect(clock.now()).toEqual(new Date(START.getTime() + 1500));
  });

  it("sets a new time", () => {
    const clock = new FixedClock(START);
    const later = new Date("2027-01-01T00:00:00.000Z");
    clock.set(later);
    expect(clock.now()).toEqual(later);
    later.setTime(0);
    expect(clock.now()).toEqual(new Date("2027-01-01T00:00:00.000Z"));
  });
});
