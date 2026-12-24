import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { parseToolFingerprintId, toPublicToolFingerprintId } from "./tool-fingerprint-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("parseToolFingerprintId", () => {
  it.each([
    ["no prefix", UUID],
    ["a tool_ id", `tool_${UUID}`],
    ["an up_ id", `up_${UUID}`],
    ["a ws_ id", `ws_${UUID}`],
    ["an uppercase UUID", `fp_${UUID.toUpperCase()}`],
    ["a UUID without dashes", "fp_0193a5e17b1c7d2e8f3a4b5c6d7e8f01"],
    ["only the prefix", "fp_"],
    ["an empty string", ""],
    ["trailing characters", `fp_${UUID}x`],
    ["a trailing newline", `fp_${UUID}\n`],
    ["a short id", "fp_123"],
  ])("throws VF_NOT_FOUND for %s", (_n, raw) => {
    const caught = catchError(() => parseToolFingerprintId(raw));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("VF_NOT_FOUND");
  });

  it("does not echo the input in the error", () => {
    const caught = catchError(() => parseToolFingerprintId("fp_distinctive-input-text"));

    expect(caught).toBeInstanceOf(DomainError);
    expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain(
      "distinctive-input-text",
    );
  });

  it("returns the dashed lowercase UUID inside fp_<uuid>", () => {
    expect(parseToolFingerprintId(`fp_${UUID}`)).toBe(UUID);
  });
});

describe("toPublicToolFingerprintId", () => {
  it("gives fp_ plus the dashed lowercase UUID", () => {
    expect(toPublicToolFingerprintId(UUID)).toBe(`fp_${UUID}`);
  });

  it("round-trips with parseToolFingerprintId", () => {
    expect(parseToolFingerprintId(toPublicToolFingerprintId(UUID))).toBe(UUID);
  });
});
