import { describe, expect, it } from "vitest";

import {
  hashPassword,
  passwordNeedsRehash,
  PASSWORD_HASH_PARAMS,
  verifyPassword,
  type Argon2idParams,
} from "./index.ts";

// Small parameters keep the suite fast. Only the default-params test uses the real ones.
const FAST: Argon2idParams = { memoryKiB: 1024, timeCost: 1, parallelism: 1 };

describe("password hashing", () => {
  it("verifyPassword returns false for a wrong password", async () => {
    const encoded = await hashPassword("correct horse", FAST);
    expect(await verifyPassword(encoded, "wrong horse")).toBe(false);
    expect(await verifyPassword(encoded, "")).toBe(false);
  });

  it("verifyPassword returns false (does not throw) for a malformed or non-argon2id encoded hash", async () => {
    const inputs = [
      "",
      "not-a-hash",
      "$argon2id$v=19$m=19456,t=2,p=1$bad",
      "$argon2id$",
      "$$$$$$",
      "\u0000\u0000",
      "x".repeat(10_000),
    ];
    for (const input of inputs) {
      await expect(verifyPassword(input, "password")).resolves.toBe(false);
    }
  });

  it("verifyPassword rejects an encoded hash that uses argon2i or argon2d", async () => {
    const encoded = await hashPassword("password", FAST);
    expect(encoded.startsWith("$argon2id$")).toBe(true);
    // Same salt and digest with another type name: it must be refused by type,
    // never accepted, even if the library could parse it.
    const asArgon2i = encoded.replace("$argon2id$", "$argon2i$");
    const asArgon2d = encoded.replace("$argon2id$", "$argon2d$");
    expect(asArgon2i).not.toBe(encoded);
    expect(asArgon2d).not.toBe(encoded);
    expect(await verifyPassword(asArgon2i, "password")).toBe(false);
    expect(await verifyPassword(asArgon2d, "password")).toBe(false);
  });

  it("hashPassword uses a new random salt each time", async () => {
    const first = await hashPassword("same password", FAST);
    const second = await hashPassword("same password", FAST);
    expect(first).not.toBe(second);
    expect(await verifyPassword(first, "same password")).toBe(true);
    expect(await verifyPassword(second, "same password")).toBe(true);
  });

  it("passwordNeedsRehash is true when stored parameters are weaker than current", async () => {
    const stored = await hashPassword("password", FAST);
    expect(passwordNeedsRehash(stored, { ...FAST, memoryKiB: 2048 })).toBe(true);
    expect(passwordNeedsRehash(stored, { ...FAST, timeCost: 2 })).toBe(true);
    expect(passwordNeedsRehash(stored, { ...FAST, parallelism: 2 })).toBe(true);
  });

  it("passwordNeedsRehash is false when stored parameters equal current", async () => {
    const stored = await hashPassword("password", FAST);
    expect(passwordNeedsRehash(stored, FAST)).toBe(false);
  });

  it("passwordNeedsRehash is false when stored parameters are stronger than current", async () => {
    const stored = await hashPassword("password", { ...FAST, memoryKiB: 2048 });
    expect(passwordNeedsRehash(stored, FAST)).toBe(false);
  });

  it("passwordNeedsRehash is true for a malformed string or a non-argon2id hash", async () => {
    expect(passwordNeedsRehash("", FAST)).toBe(true);
    expect(passwordNeedsRehash("not-a-hash", FAST)).toBe(true);
    expect(passwordNeedsRehash("$argon2id$v=19$m=abc,t=1,p=1$c2FsdA$ZGlnZXN0", FAST)).toBe(true);
    const encoded = await hashPassword("password", FAST);
    expect(passwordNeedsRehash(encoded.replace("$argon2id$", "$argon2i$"), FAST)).toBe(true);
    expect(passwordNeedsRehash(encoded.replace("$argon2id$", "$argon2d$"), FAST)).toBe(true);
  });

  it("the default parameters are the reviewed values", async () => {
    expect(PASSWORD_HASH_PARAMS).toEqual({ memoryKiB: 19456, timeCost: 2, parallelism: 1 });
    const encoded = await hashPassword("password");
    expect(encoded.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(passwordNeedsRehash(encoded)).toBe(false);
  });

  // Vector from the Argon2 reference implementation's test.c. RFC 9106's vector
  // needs secret and associated data inputs, which @node-rs/argon2 does not expose
  // through verify, so it cannot be used here.
  it("argon2id matches the reference test vector", async () => {
    const vector =
      "$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc";
    expect(await verifyPassword(vector, "password")).toBe(true);
    expect(await verifyPassword(vector, "passwordX")).toBe(false);
  });

  it("hashPassword then verifyPassword round-trips, including a non-ASCII password", async () => {
    for (const plain of ["simple", "pässwörd-日本語-🔐", "with spaces and\ttabs"]) {
      const encoded = await hashPassword(plain, FAST);
      expect(await verifyPassword(encoded, plain)).toBe(true);
    }
  });

  it("the PHC string never contains the plain password", async () => {
    const plain = "hunter2-unique-marker";
    const encoded = await hashPassword(plain, FAST);
    expect(encoded).not.toContain(plain);
    expect(encoded).not.toContain(Buffer.from(plain).toString("base64").replace(/=+$/, ""));
  });
});
