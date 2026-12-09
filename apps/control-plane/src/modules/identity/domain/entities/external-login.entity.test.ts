import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { ExternalLogin } from "./external-login.entity.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectInvalidProviderUserId(value: string): DomainError {
  const error = thrown(() => createWith(value));
  expect(error).toBeInstanceOf(DomainError);
  const domainError = error as DomainError;
  expect(domainError.code).toBe("VF_VALIDATION_FAILED");
  expect(domainError.details?.map((d) => d.field)).toEqual(["provider_user_id"]);
  return domainError;
}

const T0 = new Date("2026-12-08T10:00:00Z");
const LOGIN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f05";
const GOOGLE_SUB = "109876543210987654321";

function createWith(providerUserId: string, now: Date = T0): ExternalLogin {
  return ExternalLogin.create({
    id: LOGIN_ID,
    userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    provider: "google",
    providerUserId,
    now,
  });
}

describe("ExternalLogin", () => {
  it("accepts a typical Google sub and exposes its fields", () => {
    const login = createWith(GOOGLE_SUB);
    expect(login.id).toBe(LOGIN_ID);
    expect(login.userId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(login.provider).toBe("google");
    expect(login.providerUserId).toBe(GOOGLE_SUB);
    expect(login.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("accepts a provider user id of 255 characters", () => {
    const value = "a".repeat(255);
    expect(createWith(value).providerUserId).toBe(value);
  });

  it("accepts the first and last printable ASCII characters", () => {
    expect(createWith("!~").providerUserId).toBe("!~");
  });

  it("rejects an empty provider user id", () => {
    expectInvalidProviderUserId("");
  });

  it("rejects a provider user id of 256 characters", () => {
    expectInvalidProviderUserId("a".repeat(256));
  });

  it("rejects a space", () => {
    expectInvalidProviderUserId("abc def");
  });

  it("rejects a newline", () => {
    expectInvalidProviderUserId("abc\ndef");
  });

  it("rejects a non-ASCII character", () => {
    expectInvalidProviderUserId("abcé");
  });

  it("rejects a NUL character", () => {
    expectInvalidProviderUserId("abc\u0000def");
  });

  it("does not echo the submitted value in the message or details", () => {
    const secret = "sub-with space-9f8e7d";
    const error = expectInvalidProviderUserId(secret);
    expect(error.message).not.toContain(secret);
    expect(JSON.stringify(error.details)).not.toContain(secret);
    expect(Array.from(error.message)).not.toHaveLength(0);
  });

  it("createdAt returns a copy and the given date is copied", () => {
    const now = new Date(T0.getTime());
    const login = createWith(GOOGLE_SUB, now);
    now.setFullYear(2000);
    login.createdAt.setFullYear(2000);
    expect(login.createdAt.toISOString()).toBe(T0.toISOString());
  });
});
