import { describe, expect, it } from "vitest";
import { PlainPassword } from "../../domain/plain-password.ts";
import { FakePasswordHasher } from "./fake-password-hasher.ts";

const RIGHT = PlainPassword.create("correct horse battery");
const WRONG = PlainPassword.create("wrong horse battery!");

describe("FakePasswordHasher", () => {
  it("verifies the right password", async () => {
    const hasher = new FakePasswordHasher();
    expect(await hasher.verify(await hasher.hash(RIGHT), RIGHT)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const hasher = new FakePasswordHasher();
    expect(await hasher.verify(await hasher.hash(RIGHT), WRONG)).toBe(false);
  });

  it("does not store the password as the hash", async () => {
    const hasher = new FakePasswordHasher();
    const hash = await hasher.hash(RIGHT);
    expect(hash).not.toBe(RIGHT.value);
    expect(hash).not.toContain(RIGHT.value);
  });

  it("verifyAgainstDummy resolves false and is counted", async () => {
    const hasher = new FakePasswordHasher();
    expect(await hasher.verifyAgainstDummy(RIGHT)).toBe(false);
    expect(hasher.verifyCalls).toBe(1);
  });

  it("counts verify and verifyAgainstDummy calls together", async () => {
    const hasher = new FakePasswordHasher();
    const hash = await hasher.hash(RIGHT);
    expect(hasher.verifyCalls).toBe(0);
    await hasher.verify(hash, RIGHT);
    await hasher.verifyAgainstDummy(RIGHT);
    expect(hasher.verifyCalls).toBe(2);
  });

  it("starts at parameters version 1", () => {
    expect(new FakePasswordHasher().parametersVersion).toBe(1);
  });

  it("needs no rehash for a fresh hash", async () => {
    const hasher = new FakePasswordHasher();
    expect(hasher.needsRehash(await hasher.hash(RIGHT))).toBe(false);
  });

  it("needs a rehash once the parameters version is raised", async () => {
    const hasher = new FakePasswordHasher();
    const old = await hasher.hash(RIGHT);
    hasher.parametersVersion = 2;
    expect(hasher.needsRehash(old)).toBe(true);
    expect(hasher.needsRehash(await hasher.hash(RIGHT))).toBe(false);
  });

  it("still verifies an old hash after the version is raised", async () => {
    const hasher = new FakePasswordHasher();
    const old = await hasher.hash(RIGHT);
    hasher.parametersVersion = 2;
    expect(await hasher.verify(old, RIGHT)).toBe(true);
  });
});
