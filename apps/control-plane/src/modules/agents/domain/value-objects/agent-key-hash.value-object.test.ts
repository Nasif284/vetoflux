import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentKeyHash } from "./agent-key-hash.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("AgentKeyHash", () => {
  it.each([
    ["0 bytes", 0],
    ["31 bytes", 31],
    ["33 bytes", 33],
  ])("refuses %s as malformed key material", (_label, size) => {
    const error = thrown(() => AgentKeyHash.create(new Uint8Array(size)));
    expect(error.code).toBe(ErrorCodes.INTERNAL);
  });

  it("accepts exactly 32 bytes", () => {
    const hash = AgentKeyHash.create(new Uint8Array(32).fill(5));
    expect(hash.bytes()).toEqual(new Uint8Array(32).fill(5));
  });

  it("copies the input, so changing the caller's array later does not change the hash", () => {
    const input = new Uint8Array(32).fill(5);
    const hash = AgentKeyHash.create(input);
    input.fill(9);
    expect(hash.bytes()).toEqual(new Uint8Array(32).fill(5));
  });

  it("returns a copy from bytes(), so changing the result does not change the hash", () => {
    const hash = AgentKeyHash.create(new Uint8Array(32).fill(5));
    const first = hash.bytes();
    first.fill(9);
    expect(hash.bytes()).toEqual(new Uint8Array(32).fill(5));
    expect(hash.bytes()).not.toBe(hash.bytes());
  });
});
