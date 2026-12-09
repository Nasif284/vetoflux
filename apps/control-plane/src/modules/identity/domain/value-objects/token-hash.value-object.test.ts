import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { TokenHash } from "./token-hash.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRejected(fn: () => unknown, field: string): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  const domainError = error as DomainError;
  expect(domainError.code).toBe("VF_VALIDATION_FAILED");
  expect(domainError.details?.map((d) => d.field)).toEqual([field]);
}

function bytes(length: number, fill = 7): Uint8Array {
  return new Uint8Array(length).fill(fill);
}

describe("TokenHash", () => {
  it("accepts exactly 32 bytes", () => {
    expect(TokenHash.create(bytes(32)).toBytes()).toEqual(bytes(32));
  });

  it("rejects 0 bytes", () => {
    expectRejected(() => TokenHash.create(bytes(0)), "token_hash");
  });

  it("rejects 31 bytes", () => {
    expectRejected(() => TokenHash.create(bytes(31)), "token_hash");
  });

  it("rejects 33 bytes", () => {
    expectRejected(() => TokenHash.create(bytes(33)), "token_hash");
  });

  it("does not change when the input array is mutated after create", () => {
    const input = bytes(32);
    const hash = TokenHash.create(input);
    input.fill(0);
    expect(hash.toBytes()).toEqual(bytes(32));
  });

  it("does not change when the returned array is mutated", () => {
    const hash = TokenHash.create(bytes(32));
    hash.toBytes().fill(0);
    expect(hash.toBytes()).toEqual(bytes(32));
  });

  it("returns a new array on every toBytes call", () => {
    const hash = TokenHash.create(bytes(32));
    expect(hash.toBytes()).not.toBe(hash.toBytes());
  });
});
