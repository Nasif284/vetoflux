import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ConfigVersion } from "./config-version.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("ConfigVersion", () => {
  it.each([
    ["an empty string", ""],
    ["zero", "0"],
    ["a minus sign", "-1"],
    ["a plus sign", "+1"],
    ["a leading space", " 1"],
    ["a trailing space", "1 "],
    ["a trailing line break", "1\n"],
    ["a leading zero", "01"],
    ["a decimal point", "1.0"],
    ["an exponent", "1e3"],
    ["hex", "0x10"],
    ["a bigint suffix", "1n"],
    ["letters", "abc"],
    ["non-ASCII digits", "١٢"],
    ["20 digits", `1${"0".repeat(19)}`],
  ])("parse refuses %s", (_label, text) => {
    const error = thrown(() => ConfigVersion.parse(text));
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it.each([0n, -1n])("create refuses %s", (value) => {
    const error = thrown(() => ConfigVersion.create(value));
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it.each([
    ["1 digit", "1", 1n],
    ["19 digits", "9".repeat(19), 9_999_999_999_999_999_999n],
  ])("parses %s", (_label, text, value) => {
    expect(ConfigVersion.parse(text).value).toBe(value);
  });

  it("keeps precision above 2^53", () => {
    const version = ConfigVersion.parse("9007199254740993");
    expect(version.value).toBe(9_007_199_254_740_993n);
    expect(version.toString()).toBe("9007199254740993");
    expect(version.equals(ConfigVersion.create(9_007_199_254_740_992n))).toBe(false);
    expect(version.isHigherThan(ConfigVersion.create(9_007_199_254_740_992n))).toBe(true);
  });

  it("equals another ConfigVersion with the same value", () => {
    expect(ConfigVersion.create(7n).equals(ConfigVersion.parse("7"))).toBe(true);
    expect(ConfigVersion.create(7n).equals(ConfigVersion.create(8n))).toBe(false);
  });

  it("is higher only than a lower version, never than an equal one", () => {
    const seven = ConfigVersion.create(7n);
    expect(seven.isHigherThan(ConfigVersion.create(6n))).toBe(true);
    expect(seven.isHigherThan(ConfigVersion.create(7n))).toBe(false);
    expect(seven.isHigherThan(ConfigVersion.create(8n))).toBe(false);
  });

  it("compares as numbers, not as text", () => {
    expect(ConfigVersion.parse("10").isHigherThan(ConfigVersion.parse("9"))).toBe(true);
  });
});
