import { describe, expect, it } from "vitest";
import { newRandomPassword } from "./random-password.ts";

describe("newRandomPassword", () => {
  it("returns 64 lowercase hex characters", () => {
    const password = newRandomPassword();

    expect(password).toHaveLength(64);
    expect(password).toMatch(/^[0-9a-f]{64}$/);
  });

  it("returns a different password on each call", () => {
    expect(newRandomPassword()).not.toBe(newRandomPassword());
  });

  it("returns 1000 distinct passwords in 1000 calls", () => {
    const passwords = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      passwords.add(newRandomPassword());
    }

    expect(passwords.size).toBe(1000);
  });

  it("is safe in a connection URL without encoding", () => {
    const password = newRandomPassword();

    expect(encodeURIComponent(password)).toBe(password);
  });
});
