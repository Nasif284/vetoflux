import { describe, expect, it } from "vitest";
import { toPublicToolFingerprintId } from "./tool-fingerprint-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

describe("toPublicToolFingerprintId", () => {
  it("gives fp_ plus the dashed lowercase UUID", () => {
    expect(toPublicToolFingerprintId(UUID)).toBe(`fp_${UUID}`);
  });
});
