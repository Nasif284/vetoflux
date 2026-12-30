import { describe, expect, it } from "vitest";
import { ConfigFreshness } from "./config-freshness.ts";

const STORED = new Date("2026-12-30T12:00:00.000Z");
const INVALID = new Date("not a date");

function after(ms: number): Date {
  return new Date(STORED.getTime() + ms);
}

describe("ConfigFreshness.isConfirmed", () => {
  it.each([
    ["1 ms past 10 seconds", 10_001, false],
    ["an hour later", 3_600_000, false],
    ["before the confirmation (the clock went back)", -1, false],
    ["exactly 10 seconds", 10_000, true],
    ["at the confirmation", 0, true],
  ])("%s: %i ms gives %s", (_label, ms, expected) => {
    expect(ConfigFreshness.isConfirmed(STORED, after(ms))).toBe(expected);
  });

  it.each([
    ["confirmedAt", INVALID, STORED],
    ["now", STORED, INVALID],
  ])("is false when %s is not a valid date", (_label, confirmedAt, now) => {
    expect(ConfigFreshness.isConfirmed(confirmedAt, now)).toBe(false);
  });
});

describe("ConfigFreshness.mayKeepOldConfig", () => {
  it("is true while no newer version has failed to load", () => {
    expect(ConfigFreshness.mayKeepOldConfig(null, STORED)).toBe(true);
  });

  it("is false when nothing failed but now is not a valid date", () => {
    expect(ConfigFreshness.mayKeepOldConfig(null, INVALID)).toBe(false);
  });

  it.each([
    ["exactly 60 seconds", 60_000, false],
    ["an hour later", 3_600_000, false],
    ["before the failure (the clock went back)", -1, false],
    ["1 ms short of 60 seconds", 59_999, true],
    ["at the failure", 0, true],
  ])("%s: %i ms gives %s", (_label, ms, expected) => {
    expect(ConfigFreshness.mayKeepOldConfig(STORED, after(ms))).toBe(expected);
  });

  it.each([
    ["newerFailedSince", INVALID, STORED],
    ["now", STORED, INVALID],
  ])("is false when %s is not a valid date", (_label, newerFailedSince, now) => {
    expect(ConfigFreshness.mayKeepOldConfig(newerFailedSince, now)).toBe(false);
  });
});

describe("ConfigFreshness.isKeyLookupFresh", () => {
  it.each([
    ["1 ms past 5 seconds", 5_001, false],
    ["before the read (the clock went back)", -1, false],
    ["exactly 5 seconds", 5_000, true],
    ["at the read", 0, true],
  ])("%s: %i ms gives %s", (_label, ms, expected) => {
    expect(ConfigFreshness.isKeyLookupFresh(STORED, after(ms))).toBe(expected);
  });

  it.each([
    ["readAt", INVALID, STORED],
    ["now", STORED, INVALID],
  ])("is false when %s is not a valid date", (_label, readAt, now) => {
    expect(ConfigFreshness.isKeyLookupFresh(readAt, now)).toBe(false);
  });
});
