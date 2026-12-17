import { describe, expect, it } from "vitest";
import { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import { PlainPassword } from "../../../domain/value-objects/plain-password.value-object.ts";
import { Argon2PasswordHasher } from "./argon2-password-hasher.ts";

const password = PlainPassword.create("correct horse battery staple");

describe("Argon2PasswordHasher", () => {
  const hasher = new Argon2PasswordHasher();

  it("hashes with Argon2id and the planned cost parameters", async () => {
    const hash = await hasher.hash(password);
    expect(hash.value.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
  });

  it("uses a new random salt, so the same password hashes differently each time", async () => {
    const first = await hasher.hash(password);
    const second = await hasher.hash(password);
    expect(first.value).not.toBe(second.value);
  });

  it("accepts the right password and wrong password is rejected", async () => {
    const hash = await hasher.hash(password);
    expect(await hasher.verify(hash, password)).toEqual({ valid: true, needsRehash: false });
    const wrong = PlainPassword.create("another long passphrase");
    expect(await hasher.verify(hash, wrong)).toEqual({ valid: false, needsRehash: false });
  });

  it("fails closed on a malformed hash instead of throwing", async () => {
    const garbage = PasswordHash.create("$argon2id$garbage");
    expect(await hasher.verify(garbage, password)).toEqual({ valid: false, needsRehash: false });
  });

  it("verifyDummy resolves without throwing, every time", async () => {
    await expect(hasher.verifyDummy(password)).resolves.toBeUndefined();
    await expect(hasher.verifyDummy(password)).resolves.toBeUndefined();
  });
});
