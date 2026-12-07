import { hashPassword } from "@vetoflux/crypto";
import { describe, expect, it } from "vitest";
import { PlainPassword } from "../../domain/plain-password.ts";
import { Argon2PasswordHasher } from "./argon2-password-hasher.ts";

const PASSWORD = PlainPassword.create("correct horse battery staple");
const OTHER = PlainPassword.create("a completely different one");

// Much cheaper than the real settings, so the hash counts as "weaker than today's".
const WEAK_PARAMS = { memoryKiB: 1024, timeCost: 1, parallelism: 1 };

async function elapsedMs(work: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await work();
  return performance.now() - start;
}

describe("Argon2PasswordHasher", () => {
  it("does not match a malformed encoded hash and does not throw", async () => {
    const hasher = new Argon2PasswordHasher();
    expect(await hasher.verify("not-a-hash", PASSWORD)).toBe(false);
    expect(await hasher.verify("", PASSWORD)).toBe(false);
  });

  it("refuses a hash that is not Argon2id", async () => {
    const hasher = new Argon2PasswordHasher();
    const argon2i =
      "$argon2i$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2g";
    expect(await hasher.verify(argon2i, PASSWORD)).toBe(false);
  });

  it("rejects the wrong password", async () => {
    const hasher = new Argon2PasswordHasher();
    const encoded = await hasher.hash(PASSWORD);
    expect(await hasher.verify(encoded, OTHER)).toBe(false);
  });

  it("verifies the right password against its own hash", async () => {
    const hasher = new Argon2PasswordHasher();
    const encoded = await hasher.hash(PASSWORD);
    expect(encoded.startsWith("$argon2id$")).toBe(true);
    expect(await hasher.verify(encoded, PASSWORD)).toBe(true);
  });

  it("verifyAgainstDummy always gives false, whatever the password", async () => {
    const hasher = new Argon2PasswordHasher();
    expect(await hasher.verifyAgainstDummy(PASSWORD)).toBe(false);
    expect(await hasher.verifyAgainstDummy(OTHER)).toBe(false);
    expect(await hasher.verifyAgainstDummy(PlainPassword.create("x".repeat(128)))).toBe(false);
  });

  it("verifyAgainstDummy does real Argon2 work, like verify does", async () => {
    const hasher = new Argon2PasswordHasher();
    const encoded = await hasher.hash(PASSWORD);
    // The first call also builds the dummy hash; the second one only verifies.
    await hasher.verifyAgainstDummy(PASSWORD);
    const dummyMs = await elapsedMs(() => hasher.verifyAgainstDummy(PASSWORD));
    const verifyMs = await elapsedMs(() => hasher.verify(encoded, OTHER));
    // Not a ratio: only proves neither path returns early without hashing.
    expect(verifyMs).toBeGreaterThan(1);
    expect(dummyMs).toBeGreaterThan(1);
  });

  it("needsRehash is false for a hash made with today's settings", async () => {
    const hasher = new Argon2PasswordHasher();
    expect(hasher.needsRehash(await hasher.hash(PASSWORD))).toBe(false);
  });

  it("needsRehash is true for a hash made with weaker settings", async () => {
    const hasher = new Argon2PasswordHasher();
    const weak = await hashPassword("correct horse battery staple", WEAK_PARAMS);
    expect(hasher.needsRehash(weak)).toBe(true);
  });

  it("needsRehash is true for a malformed hash", () => {
    expect(new Argon2PasswordHasher().needsRehash("garbage")).toBe(true);
  });

  describe("the dummy hash", () => {
    it("is not cached forever when making it fails: the next call tries again", async () => {
      const real = await hashPassword("unknown to everyone", WEAK_PARAMS);
      let calls = 0;
      const hasher = new Argon2PasswordHasher({
        makeDummyHash: () => {
          calls += 1;
          return calls === 1 ? Promise.reject(new Error("out of memory")) : Promise.resolve(real);
        },
      });

      await expect(hasher.verifyAgainstDummy(PASSWORD)).rejects.toThrow("out of memory");
      expect(await hasher.verifyAgainstDummy(PASSWORD)).toBe(false);
      expect(calls).toBe(2);
    });

    it("is made once for two concurrent first calls", async () => {
      const real = await hashPassword("unknown to everyone", WEAK_PARAMS);
      let calls = 0;
      const hasher = new Argon2PasswordHasher({
        makeDummyHash: () => {
          calls += 1;
          return Promise.resolve(real);
        },
      });

      const results = await Promise.all([
        hasher.verifyAgainstDummy(PASSWORD),
        hasher.verifyAgainstDummy(OTHER),
      ]);

      expect(results).toEqual([false, false]);
      expect(calls).toBe(1);
    });
  });
});
