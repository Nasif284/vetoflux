import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { PasswordHash } from "./password-hash.value-object.ts";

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

const ENCODED = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$aGFzaGhhc2hoYXNo";

describe("PasswordHash", () => {
  it("accepts an Argon2id encoded hash", () => {
    expect(PasswordHash.create(ENCODED).value).toBe(ENCODED);
  });

  it("rejects an empty string", () => {
    expectRejected(() => PasswordHash.create(""), "password_hash");
  });

  it("rejects an Argon2i hash", () => {
    expectRejected(
      () => PasswordHash.create("$argon2i$v=19$m=4096,t=3,p=1$c2FsdA$aGFzaA"),
      "password_hash",
    );
  });

  it("rejects a bcrypt hash", () => {
    expectRejected(
      // A made-up bcrypt-shaped string, not a real hash.
      // nosemgrep: generic.secrets.security.detected-bcrypt-hash.detected-bcrypt-hash
      () => PasswordHash.create("$2b$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234"),
      "password_hash",
    );
  });

  it("rejects a plain string that only mentions argon2id", () => {
    expectRejected(() => PasswordHash.create("argon2id"), "password_hash");
  });
});
