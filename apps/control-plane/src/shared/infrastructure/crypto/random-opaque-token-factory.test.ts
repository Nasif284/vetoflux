import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { RandomOpaqueTokenFactory } from "./random-opaque-token-factory.ts";

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

describe("RandomOpaqueTokenFactory", () => {
  const factory = new RandomOpaqueTokenFactory();

  it("creates a 256-bit token encoded as 43 base64url characters", () => {
    const { value } = factory.create();
    expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(value, "base64url")).toHaveLength(32);
  });

  it("stores the SHA-256 of the token value as its hash", () => {
    const { value, hash } = factory.create();
    expect(Buffer.from(hash.toBytes()).toString("hex")).toBe(sha256Hex(value));
  });

  it("creates a different token each time", () => {
    expect(factory.create().value).not.toBe(factory.create().value);
  });

  it("hashOf gives the same hash that create stored for that value", () => {
    const { value, hash } = factory.create();
    expect(factory.hashOf(value).toBytes()).toEqual(hash.toBytes());
  });

  it("hashOf is plain SHA-256 of the UTF-8 value", () => {
    expect(Buffer.from(factory.hashOf("abc").toBytes()).toString("hex")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
