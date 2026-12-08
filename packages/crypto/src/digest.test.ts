import { describe, it, expect } from "vitest";
import { sha256 } from "./digest.ts";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

describe("sha256", () => {
  it('sha256 matches the known digest of "abc"', () => {
    expect(hex(sha256("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("sha256 matches the known digest of the empty string", () => {
    expect(hex(sha256(""))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("sha256 gives the same digest for a string and its UTF-8 bytes", () => {
    expect(hex(sha256("abc"))).toBe(hex(sha256(new TextEncoder().encode("abc"))));
  });

  it("sha256 returns a 32-byte Uint8Array", () => {
    const result = sha256("abc");
    expect(result).toBeInstanceOf(Uint8Array);
    expect(result.length).toBe(32);
  });
});
