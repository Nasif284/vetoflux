import { sha256 } from "@vetoflux/crypto";
import { describe, expect, it } from "vitest";
import { RandomTokenFactory } from "./random-token-factory.ts";

describe("RandomTokenFactory", () => {
  it("makes a token of 32 random bytes as 43 base64url characters", () => {
    const { token } = new RandomTokenFactory().create();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("never gives the same token twice", () => {
    const factory = new RandomTokenFactory();
    const first = factory.create();
    const second = factory.create();
    expect(first.token).not.toBe(second.token);
    expect(first.hash).not.toEqual(second.hash);
  });

  it("stores the SHA-256 of the token, not the token", () => {
    const { token, hash } = new RandomTokenFactory().create();
    expect(hash).toHaveLength(32);
    expect(hash).toEqual(sha256(token));
  });

  it("hashes a returned token to the stored hash", () => {
    const factory = new RandomTokenFactory();
    const { token, hash } = factory.create();
    expect(factory.hash(token)).toEqual(hash);
  });

  it("gives a different hash for a different token", () => {
    const factory = new RandomTokenFactory();
    const { token } = factory.create();
    expect(factory.hash(`${token}x`)).not.toEqual(factory.hash(token));
  });
});
