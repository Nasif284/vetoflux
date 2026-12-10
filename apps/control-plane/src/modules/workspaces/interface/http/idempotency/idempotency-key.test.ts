import { createHash } from "node:crypto";
import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { readIdempotencyKey, requestHashOf } from "./idempotency-key.ts";

function failureOf(work: () => unknown): DomainError {
  try {
    work();
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected the call to throw");
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

describe("readIdempotencyKey", () => {
  it.each([
    ["empty", ""],
    ["256 characters", "k".repeat(256)],
    ["a tab", "key\t1"],
    ["a control character", "key\u00011"],
    ["DEL", "key\u007f1"],
    ["a non-ASCII letter", "clé-1"],
    ["a newline", "key\n1"],
  ])("rejects a key that is %s with VF_VALIDATION_FAILED", (_name, raw) => {
    const error = failureOf(() => readIdempotencyKey(raw));

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(error.details).toEqual([{ field: "Idempotency-Key", rule: "format" }]);
  });

  it("does not put the submitted value in the error", () => {
    const submitted = "client-chosen-text-12345\u0001";

    const error = failureOf(() => readIdempotencyKey(submitted));

    expect(error.message).not.toContain("client-chosen-text-12345");
    expect(JSON.stringify(error.details)).not.toContain("client-chosen-text-12345");
  });

  it("returns undefined when the header is absent", () => {
    expect(readIdempotencyKey(undefined)).toBeUndefined();
  });

  it.each([
    ["one character", "k"],
    ["255 characters", "k".repeat(255)],
    ["spaces and symbols (0x20 to 0x7E)", ` !"#~ key_1:2/3 `],
  ])("returns the key when it is %s", (_name, raw) => {
    expect(readIdempotencyKey(raw)).toBe(raw);
  });
});

describe("requestHashOf", () => {
  it("is 32 bytes (SHA-256)", () => {
    expect(requestHashOf({ a: 1 })).toHaveLength(32);
  });

  it("is the SHA-256 of the JSON with sorted keys", () => {
    const expected = createHash("sha256").update('{"a":1,"b":{"c":2,"d":3}}').digest("hex");

    expect(hex(requestHashOf({ b: { d: 3, c: 2 }, a: 1 }))).toBe(expected);
  });

  it("is the same when the keys come in another order", () => {
    expect(hex(requestHashOf({ a: 1, b: 2 }))).toBe(hex(requestHashOf({ b: 2, a: 1 })));
  });

  it("is the same when nested keys come in another order", () => {
    expect(hex(requestHashOf({ x: { a: 1, b: 2 } }))).toBe(
      hex(requestHashOf({ x: { b: 2, a: 1 } })),
    );
  });

  it("differs when a value changes", () => {
    expect(hex(requestHashOf({ a: 1, b: 2 }))).not.toBe(hex(requestHashOf({ a: 1, b: 3 })));
  });

  it("differs when a nested value changes", () => {
    expect(hex(requestHashOf({ x: { a: 1 } }))).not.toBe(hex(requestHashOf({ x: { a: 2 } })));
  });

  it("treats a key set to undefined like an absent key", () => {
    expect(hex(requestHashOf({ slug: "acme", time_zone: undefined }))).toBe(
      hex(requestHashOf({ slug: "acme" })),
    );
  });
});
