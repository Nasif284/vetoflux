import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { TimeZone } from "./time-zone.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRejected(fn: () => unknown, field: string): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  const domainError = error as DomainError;
  expect(domainError.code).toBe("VF_VALIDATION_FAILED");
  expect(domainError.details?.map((d) => d.field)).toEqual([field]);
}

describe("TimeZone", () => {
  it.each([
    ["an unknown zone", "Mars/Olympus"],
    ["an empty string", ""],
    ["a trailing space", "utc "],
    ["a leading space", " UTC"],
    ["a prototype key", "__proto__"],
    ["a positive UTC offset", "+05:30"],
    ["a negative UTC offset", "-08:00"],
  ])("rejects %s", (_label, raw) => {
    expectRejected(() => TimeZone.create(raw), "time_zone");
  });

  it("accepts UTC", () => {
    expect(TimeZone.create("UTC").value).toBe("UTC");
  });

  it("accepts Asia/Kolkata", () => {
    expect(TimeZone.create("Asia/Kolkata").value).toBe("Asia/Kolkata");
  });

  it("accepts Europe/Kyiv, a current IANA name that Node's own list files under Europe/Kiev", () => {
    expect(TimeZone.create("Europe/Kyiv").value).toBe("Europe/Kyiv");
  });

  it("accepts a name in a different case and stores it exactly as sent", () => {
    expect(TimeZone.create("asia/kolkata").value).toBe("asia/kolkata");
  });

  it("equals another TimeZone with the same name", () => {
    expect(TimeZone.create("UTC").equals(TimeZone.create("UTC"))).toBe(true);
  });

  it("does not equal a different TimeZone", () => {
    expect(TimeZone.create("UTC").equals(TimeZone.create("Asia/Kolkata"))).toBe(false);
  });
});
