import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { DisplayName } from "./display-name.value-object.ts";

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

describe("DisplayName", () => {
  it("accepts a normal name", () => {
    expect(DisplayName.create("Ada Lovelace").value).toBe("Ada Lovelace");
  });

  it("trims surrounding spaces", () => {
    expect(DisplayName.create("  Ada  ").value).toBe("Ada");
  });

  it("accepts a single character", () => {
    expect(DisplayName.create("A").value).toBe("A");
  });

  it("accepts 100 code points", () => {
    expect(DisplayName.create("a".repeat(100)).value).toBe("a".repeat(100));
  });

  it("counts emoji as one code point each, so 100 emoji are accepted", () => {
    expect(DisplayName.create("😀".repeat(100)).value).toBe("😀".repeat(100));
  });

  it("rejects 101 code points", () => {
    expectRejected(() => DisplayName.create("a".repeat(101)), "display_name");
  });

  it("rejects 101 emoji", () => {
    expectRejected(() => DisplayName.create("😀".repeat(101)), "display_name");
  });

  it("rejects an empty string", () => {
    expectRejected(() => DisplayName.create(""), "display_name");
  });

  it("rejects a whitespace-only string", () => {
    expectRejected(() => DisplayName.create("   "), "display_name");
  });

  it.each([
    ["newline", "\n"],
    ["carriage return", "\r"],
    ["tab", "\t"],
    ["NUL", "\u0000"],
    ["DEL", "\u007f"],
    ["C1 start", "\u0080"],
    ["C1 end", "\u009f"],
  ])("rejects a name containing a %s control character", (_name, char) => {
    expectRejected(() => DisplayName.create(`Ada${char}Lovelace`), "display_name");
  });
});
