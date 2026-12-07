import { describe, expect, it } from "vitest";
import { FakeSecureTokenFactory } from "./fake-secure-token-factory.ts";

describe("FakeSecureTokenFactory", () => {
  it("creates a different token each call", () => {
    const factory = new FakeSecureTokenFactory();
    const tokens = new Set(Array.from({ length: 20 }, () => factory.create().token));
    expect(tokens.size).toBe(20);
  });

  it("makes a 32-byte hash", () => {
    expect(new FakeSecureTokenFactory().create().hash).toHaveLength(32);
    expect(new FakeSecureTokenFactory().hash("anything")).toHaveLength(32);
  });

  it("hashing the token again gives the hash that create returned", () => {
    const factory = new FakeSecureTokenFactory();
    const created = factory.create();
    expect(Array.from(factory.hash(created.token))).toEqual(Array.from(created.hash));
  });

  it("gives different hashes to different created tokens", () => {
    const factory = new FakeSecureTokenFactory();
    const a = factory.create();
    const b = factory.create();
    expect(Array.from(a.hash)).not.toEqual(Array.from(b.hash));
  });

  it("gives different hashes to tokens that were never created", () => {
    const factory = new FakeSecureTokenFactory();
    const long = "a".repeat(200);
    expect(Array.from(factory.hash("attacker-token"))).not.toEqual(
      Array.from(factory.hash("attacker-token2")),
    );
    expect(Array.from(factory.hash(long))).not.toEqual(Array.from(factory.hash(`${long}x`)));
    expect(Array.from(factory.hash("attacker-token"))).not.toEqual(Array.from(factory.hash(long)));
  });
});
