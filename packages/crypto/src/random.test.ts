import { describe, it, expect } from "vitest";
import { randomToken } from "./random.ts";

describe("randomToken", () => {
  it("randomToken gives 43 base64url characters for 32 bytes and never repeats in 10,000 draws", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
      const token = randomToken(32);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      seen.add(token);
    }
    expect(seen.size).toBe(10_000);
  });

  it("randomToken defaults to 32 bytes", () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("randomToken(16) gives 22 characters", () => {
    expect(randomToken(16)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
