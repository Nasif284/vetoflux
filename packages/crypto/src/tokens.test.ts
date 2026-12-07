import { describe, expect, it } from "vitest";

import { constantTimeEqual, randomToken, sha256 } from "./index.ts";

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

describe("constantTimeEqual", () => {
  it("constantTimeEqual returns false for different lengths without throwing", () => {
    const a = new Uint8Array([1, 2, 3]);
    expect(() => constantTimeEqual(a, new Uint8Array([1, 2]))).not.toThrow();
    expect(constantTimeEqual(a, new Uint8Array([1, 2]))).toBe(false);
    expect(constantTimeEqual(a, new Uint8Array([1, 2, 3, 4]))).toBe(false);
    expect(constantTimeEqual(a, new Uint8Array(0))).toBe(false);
    expect(constantTimeEqual(new Uint8Array(0), a)).toBe(false);
  });

  it("constantTimeEqual returns false when one byte differs", () => {
    const base = new Uint8Array(32).map((_, i) => i);
    for (const index of [0, 16, 31]) {
      const changed = new Uint8Array(base);
      changed[index] = (base[index] ?? 0) ^ 0x01;
      expect(constantTimeEqual(base, changed)).toBe(false);
    }
  });

  it("constantTimeEqual returns true for equal bytes and for two empty arrays", () => {
    const base = new Uint8Array(32).map((_, i) => i);
    expect(constantTimeEqual(base, new Uint8Array(base))).toBe(true);
    expect(constantTimeEqual(new Uint8Array(0), new Uint8Array(0))).toBe(true);
  });
});

describe("randomToken", () => {
  it("randomToken refuses fewer than 16 bytes, fractions and over 1024 bytes", () => {
    for (const bad of [15, 0, -1, 1.5, 31.9, Number.NaN, Number.POSITIVE_INFINITY, 1025]) {
      expect(() => randomToken(bad)).toThrow(RangeError);
    }
    expect(() => randomToken(16)).not.toThrow();
    expect(() => randomToken(1024)).not.toThrow();
  });

  it("randomToken returns 32 bytes of base64url and never repeats in 10k draws", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      const token = randomToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, "base64url").length).toBe(32);
      seen.add(token);
    }
    expect(seen.size).toBe(10_000);
  });

  it("randomToken(n) decodes to n bytes", () => {
    for (const n of [16, 24, 48, 1024]) {
      const token = randomToken(n);
      expect(token).not.toContain("=");
      expect(Buffer.from(token, "base64url").length).toBe(n);
    }
  });
});

describe("sha256", () => {
  it("sha256 matches NIST vectors", () => {
    expect(toHex(sha256(""))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(toHex(sha256("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(toHex(sha256("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("sha256 returns 32 bytes", () => {
    expect(sha256("anything").length).toBe(32);
  });

  it("sha256 gives the same digest for a string and its UTF-8 bytes", () => {
    const text = "pässwörd-日本語-🔐";
    expect(toHex(sha256(text))).toBe(toHex(sha256(new TextEncoder().encode(text))));
  });
});
