import { describe, it, expect } from "vitest";
import { hash } from "@node-rs/argon2";
import { hashPassword, verifyPassword } from "./password.ts";

describe("hashPassword and verifyPassword", () => {
  it("verifyPassword returns invalid for a wrong password", async () => {
    const encoded = await hashPassword("correct-horse-battery");
    await expect(verifyPassword(encoded, "wrong-horse-battery")).resolves.toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it("verifyPassword returns invalid (does not throw) for a malformed encoded hash", async () => {
    for (const malformed of ["", "garbage", "$argon2id$v=19$m=19456,t=2,p=1$bad"]) {
      await expect(verifyPassword(malformed, "any-password")).resolves.toEqual({
        valid: false,
        needsRehash: false,
      });
    }
  });

  it("verifyPassword reports needsRehash for a hash made with weaker parameters", async () => {
    const weak = await hash("correct-horse-battery", {
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });
    await expect(verifyPassword(weak, "correct-horse-battery")).resolves.toEqual({
      valid: true,
      needsRehash: true,
    });
  });

  it("verifyPassword reports no rehash for a hash made by hashPassword", async () => {
    const encoded = await hashPassword("correct-horse-battery");
    await expect(verifyPassword(encoded, "correct-horse-battery")).resolves.toEqual({
      valid: true,
      needsRehash: false,
    });
  });

  it("hashPassword output starts with $argon2id$ and differs for the same password (salt)", async () => {
    const first = await hashPassword("correct-horse-battery");
    const second = await hashPassword("correct-horse-battery");
    expect(first.startsWith("$argon2id$")).toBe(true);
    expect(first).toContain("$v=19$m=19456,t=2,p=1$");
    expect(first).not.toBe(second);
  });

  it("Argon2id matches the reference implementation's test vector", async () => {
    const vector =
      "$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc";
    await expect(verifyPassword(vector, "password")).resolves.toEqual({
      valid: true,
      needsRehash: true,
    });
    await expect(verifyPassword(vector, "Password")).resolves.toMatchObject({ valid: false });
  });

  it("hashPassword and verifyPassword treat the NFC and NFD forms of a password as the same", async () => {
    const nfc = "café-correct-horse";
    const nfd = "café-correct-horse";
    expect(nfc).not.toBe(nfd);

    const fromNfd = await hashPassword(nfd);
    await expect(verifyPassword(fromNfd, nfc)).resolves.toMatchObject({ valid: true });

    const fromNfc = await hashPassword(nfc);
    await expect(verifyPassword(fromNfc, nfd)).resolves.toMatchObject({ valid: true });
  });
});
