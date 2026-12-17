import { describe, expect, it } from "vitest";
import { ConstantTimeSecretComparer } from "./constant-time-secret-comparer.ts";

describe("ConstantTimeSecretComparer", () => {
  const comparer = new ConstantTimeSecretComparer();

  it("accepts equal strings", () => {
    expect(comparer.equal("s3cret-value", "s3cret-value")).toBe(true);
  });

  it("rejects strings that differ in one character", () => {
    expect(comparer.equal("s3cret-value", "s3cret-valuf")).toBe(false);
  });

  it("rejects strings of different lengths without throwing", () => {
    expect(comparer.equal("short", "much longer value")).toBe(false);
    expect(comparer.equal("much longer value", "short")).toBe(false);
  });

  it("treats two empty strings as equal and empty versus non-empty as different", () => {
    expect(comparer.equal("", "")).toBe(true);
    expect(comparer.equal("", "a")).toBe(false);
    expect(comparer.equal("a", "")).toBe(false);
  });

  it("accepts equal unicode strings", () => {
    expect(comparer.equal("pässwörd-日本語", "pässwörd-日本語")).toBe(true);
  });
});
