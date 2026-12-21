import { describe, it, expect } from "vitest";
import { computeHmacSha256, hmacSha256 } from "./hmac.ts";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
const repeat = (byte: number, length: number): Uint8Array => new Uint8Array(length).fill(byte);
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

describe("hmacSha256", () => {
  it("hmacSha256 throws for a key shorter than 32 bytes", () => {
    expect(() => hmacSha256(repeat(0x0b, 31), "data")).toThrow(Error);
    expect(() => hmacSha256(new Uint8Array(0), "data")).toThrow(Error);
    expect(() => hmacSha256(repeat(0x0b, 32), "data")).not.toThrow();
  });

  it("the HMAC core matches RFC 4231 test cases 1–4 and hmacSha256 matches cases 6 and 7", () => {
    // RFC 4231 case 1
    expect(hex(computeHmacSha256(repeat(0x0b, 20), text("Hi There")))).toBe(
      "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
    );

    // RFC 4231 case 2
    expect(hex(computeHmacSha256(text("Jefe"), text("what do ya want for nothing?")))).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );

    // RFC 4231 case 3
    expect(hex(computeHmacSha256(repeat(0xaa, 20), repeat(0xdd, 50)))).toBe(
      "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe",
    );

    // RFC 4231 case 4: key is 0x01..0x19
    const case4Key = Uint8Array.from({ length: 25 }, (_, i) => i + 1);
    expect(hex(computeHmacSha256(case4Key, repeat(0xcd, 50)))).toBe(
      "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b",
    );

    const longKey = repeat(0xaa, 131);

    // RFC 4231 case 6
    const case6Data = "Test Using Larger Than Block-Size Key - Hash Key First";
    const case6Expected = "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54";
    expect(hex(hmacSha256(longKey, case6Data))).toBe(case6Expected);
    expect(hex(computeHmacSha256(longKey, case6Data))).toBe(case6Expected);

    // RFC 4231 case 7
    const case7Data =
      "This is a test using a larger than block-size key and a larger than block-size data. " +
      "The key needs to be hashed before being used by the HMAC algorithm.";
    const case7Expected = "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2";
    expect(hex(hmacSha256(longKey, case7Data))).toBe(case7Expected);
    expect(hex(computeHmacSha256(longKey, case7Data))).toBe(case7Expected);
  });

  it("hmacSha256 matches the Vetoflux agent-key vector shared with S1", () => {
    // S1 repeats this vector in Week 2 and both must match.
    const pepper = Uint8Array.from({ length: 32 }, (_, i) => i);
    const agentKey = "vf_live_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG";
    const expected = "9881453e79a4b2eb74f67eb795aecf244e7f34fd075c6d8d32f38317850d60b8";

    const result = hmacSha256(pepper, agentKey);
    expect(hex(result)).toBe(expected);
    expect(hex(hmacSha256(pepper, text(agentKey)))).toBe(expected);
    expect(result).toBeInstanceOf(Uint8Array);
    expect(result.length).toBe(32);
  });
});
