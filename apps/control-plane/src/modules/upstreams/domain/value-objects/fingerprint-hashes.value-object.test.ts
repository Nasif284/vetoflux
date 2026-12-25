import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FingerprintHashes } from "./fingerprint-hashes.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(fn: () => unknown, field: string): void {
  const error = thrown(fn);
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
  expect(error.details).toEqual([{ field, rule: ErrorRules.LENGTH }]);
}

function bytes(fill: number, length = 32): Uint8Array {
  return new Uint8Array(length).fill(fill);
}

describe("FingerprintHashes", () => {
  it.each([0, 31, 33, 64])("refuses a description hash of %i bytes", (length) => {
    expectRefused(
      () => FingerprintHashes.create({ description: bytes(1, length), schema: bytes(2) }),
      "descriptionHash",
    );
  });

  it.each([0, 31, 33, 64])("refuses a schema hash of %i bytes", (length) => {
    expectRefused(
      () => FingerprintHashes.create({ description: bytes(1), schema: bytes(2, length) }),
      "schemaHash",
    );
  });

  it("copies the bytes it is given", () => {
    // Buffer on purpose: Buffer.slice shares memory, and the database returns Buffers.
    const description = Buffer.alloc(32, 1);
    const schema = Buffer.alloc(32, 2);
    const hashes = FingerprintHashes.create({ description, schema });
    description.fill(9);
    schema.fill(9);
    expect(Array.from(hashes.description)).toEqual(Array.from(bytes(1)));
    expect(Array.from(hashes.schema)).toEqual(Array.from(bytes(2)));
  });

  it("returns copies of the bytes", () => {
    const hashes = FingerprintHashes.create({ description: bytes(1), schema: bytes(2) });
    hashes.description.fill(9);
    hashes.schema.fill(9);
    expect(Array.from(hashes.description)).toEqual(Array.from(bytes(1)));
    expect(Array.from(hashes.schema)).toEqual(Array.from(bytes(2)));
  });

  it("equals needs both the description and the schema hash to match", () => {
    const base = FingerprintHashes.create({ description: bytes(1), schema: bytes(2) });
    const lastByteDiffers = bytes(1);
    lastByteDiffers[31] = 0;
    const otherDescription = { description: lastByteDiffers, schema: bytes(2) };
    const otherSchema = { description: bytes(1), schema: bytes(3) };
    const swapped = { description: bytes(2), schema: bytes(1) };
    for (const other of [otherDescription, otherSchema, swapped]) {
      expect(base.equals(FingerprintHashes.create(other))).toBe(false);
    }
    const same = FingerprintHashes.create({ description: bytes(1), schema: bytes(2) });
    expect(base.equals(same)).toBe(true);
  });
});
