import { describe, expect, it } from "vitest";
import { ProtocolNegotiation } from "./protocol-negotiation.ts";

describe("ProtocolNegotiation", () => {
  it.each(["2024-11-05", "2025-11-25", "2026-07-28", "", " 2025-06-18", "latest"])(
    "does not support %j and offers 2025-06-18 instead",
    (version) => {
      expect(ProtocolNegotiation.supported(version)).toBeNull();
      expect(ProtocolNegotiation.versionToOffer(version)).toBe("2025-06-18");
    },
  );

  it.each(["2025-06-18", "2025-03-26"])("supports %s and offers it back", (version) => {
    expect(ProtocolNegotiation.supported(version)).toBe(version);
    expect(ProtocolNegotiation.versionToOffer(version)).toBe(version);
  });
});
