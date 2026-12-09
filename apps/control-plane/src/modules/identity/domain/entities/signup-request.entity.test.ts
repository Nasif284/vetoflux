import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { SIGNUP_REQUEST_LIFETIME_MINUTES, SignupRequest } from "./signup-request.entity.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectTokenInvalid(fn: () => unknown): DomainError {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe("VF_TOKEN_INVALID");
  return error as DomainError;
}

const T0 = new Date("2026-12-08T10:00:00Z");
const REQUEST_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const EMAIL = "new.user@example.com";

function minutesAfter(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

function issueAt(now: Date, requestedIp: string | null = "203.0.113.9"): SignupRequest {
  return SignupRequest.issue({
    id: REQUEST_ID,
    email: EmailAddress.create(EMAIL),
    tokenHash: TokenHash.create(new Uint8Array(32).fill(7)),
    requestedIp,
    now,
  });
}

describe("SignupRequest", () => {
  it("exposes the lifetime as 60 minutes", () => {
    expect(SIGNUP_REQUEST_LIFETIME_MINUTES).toBe(60);
  });

  it("issues an unused request with its fields", () => {
    const request = issueAt(T0);
    expect(request.id).toBe(REQUEST_ID);
    expect(request.email.value).toBe(EMAIL);
    expect(request.tokenHash.toBytes()).toEqual(new Uint8Array(32).fill(7));
    expect(request.requestedIp).toBe("203.0.113.9");
    expect(request.usedAt).toBeNull();
    expect(request.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("keeps a null requested ip as null", () => {
    expect(issueAt(T0, null).requestedIp).toBeNull();
  });

  it("expires 60 minutes after issue", () => {
    const request = issueAt(T0);
    expect(request.expiresAt.toISOString()).toBe(minutesAfter(T0, 60).toISOString());
  });

  it("consume one millisecond before expiry works and sets usedAt", () => {
    const request = issueAt(T0);
    const almost = new Date(request.expiresAt.getTime() - 1);
    request.consume(almost);
    expect(request.usedAt?.toISOString()).toBe(almost.toISOString());
  });

  describe("SignupRequest refuses a used token and an expired token, and expires 60 minutes after issue", () => {
    it("refuses a request that is already used", () => {
      const request = issueAt(T0);
      request.consume(minutesAfter(T0, 1));
      expectTokenInvalid(() => {
        request.consume(minutesAfter(T0, 2));
      });
    });

    it("refuses at exactly expiresAt and leaves it unused", () => {
      const request = issueAt(T0);
      expectTokenInvalid(() => {
        request.consume(request.expiresAt);
      });
      expect(request.usedAt).toBeNull();
    });

    it("refuses after expiresAt", () => {
      const request = issueAt(T0);
      expectTokenInvalid(() => {
        request.consume(minutesAfter(T0, 61));
      });
      expect(request.usedAt).toBeNull();
    });

    it("gives the same message for a used and an expired request", () => {
      const used = issueAt(T0);
      used.consume(minutesAfter(T0, 1));
      const usedError = expectTokenInvalid(() => {
        used.consume(minutesAfter(T0, 2));
      });

      const expired = issueAt(T0);
      const expiredError = expectTokenInvalid(() => {
        expired.consume(expired.expiresAt);
      });

      expect(expiredError.message).toBe(usedError.message);
    });
  });

  describe("SignupRequest consume sets usedAt once", () => {
    it("sets usedAt to the time of the first consume", () => {
      const request = issueAt(T0);
      const first = minutesAfter(T0, 1);
      request.consume(first);
      expect(request.usedAt?.toISOString()).toBe(first.toISOString());
    });

    it("a second consume fails and keeps the first usedAt", () => {
      const request = issueAt(T0);
      const first = minutesAfter(T0, 1);
      request.consume(first);
      expectTokenInvalid(() => {
        request.consume(minutesAfter(T0, 2));
      });
      expect(request.usedAt?.toISOString()).toBe(first.toISOString());
    });
  });

  it("date getters return copies that cannot change the request", () => {
    const request = issueAt(T0);
    request.consume(minutesAfter(T0, 1));
    const before = {
      createdAt: request.createdAt.getTime(),
      expiresAt: request.expiresAt.getTime(),
      usedAt: request.usedAt?.getTime(),
    };
    request.createdAt.setFullYear(2000);
    request.expiresAt.setFullYear(2000);
    request.usedAt?.setFullYear(2000);
    expect(request.createdAt.getTime()).toBe(before.createdAt);
    expect(request.expiresAt.getTime()).toBe(before.expiresAt);
    expect(request.usedAt?.getTime()).toBe(before.usedAt);
  });

  it("copies the dates it is given, so changing them later does not change the request", () => {
    const now = new Date(T0.getTime());
    const request = issueAt(now);
    const consumedAt = minutesAfter(T0, 1);
    request.consume(consumedAt);
    now.setFullYear(2000);
    consumedAt.setFullYear(2000);
    expect(request.createdAt.toISOString()).toBe(T0.toISOString());
    expect(request.usedAt?.toISOString()).toBe(minutesAfter(T0, 1).toISOString());
  });

  it("SignupRequest.restore keeps every stored field", () => {
    // A lifetime that issue() would never give: restore loads what is stored and does not recompute it.
    const request = SignupRequest.restore({
      id: REQUEST_ID,
      email: EmailAddress.create(EMAIL),
      tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
      expiresAt: minutesAfter(T0, 600),
      usedAt: minutesAfter(T0, 5),
      requestedIp: "198.51.100.4",
      createdAt: T0,
    });
    expect(request.id).toBe(REQUEST_ID);
    expect(request.email.value).toBe(EMAIL);
    expect(request.tokenHash.toBytes()).toEqual(new Uint8Array(32).fill(9));
    expect(request.expiresAt.toISOString()).toBe(minutesAfter(T0, 600).toISOString());
    expect(request.usedAt?.toISOString()).toBe(minutesAfter(T0, 5).toISOString());
    expect(request.requestedIp).toBe("198.51.100.4");
    expect(request.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("a restored request that was already used stays unusable", () => {
    const usedAt = minutesAfter(T0, 5);
    const request = SignupRequest.restore({
      id: REQUEST_ID,
      email: EmailAddress.create(EMAIL),
      tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
      expiresAt: minutesAfter(T0, 60),
      usedAt,
      requestedIp: null,
      createdAt: T0,
    });
    expectTokenInvalid(() => {
      request.consume(minutesAfter(T0, 6));
    });
    expect(request.usedAt?.toISOString()).toBe(usedAt.toISOString());
  });

  it("SignupRequest.restore does not keep references to the dates it is given", () => {
    const expiresAt = minutesAfter(T0, 60);
    const usedAt = minutesAfter(T0, 5);
    const createdAt = new Date(T0.getTime());
    const request = SignupRequest.restore({
      id: REQUEST_ID,
      email: EmailAddress.create(EMAIL),
      tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
      expiresAt,
      usedAt,
      requestedIp: null,
      createdAt,
    });
    expiresAt.setFullYear(2000);
    usedAt.setFullYear(2000);
    createdAt.setFullYear(2000);
    expect(request.expiresAt.toISOString()).toBe(minutesAfter(T0, 60).toISOString());
    expect(request.usedAt?.toISOString()).toBe(minutesAfter(T0, 5).toISOString());
    expect(request.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("isUsableAt is true for a fresh request before it expires", () => {
    const request = issueAt(T0);
    expect(request.isUsableAt(T0)).toBe(true);
    expect(request.isUsableAt(minutesAfter(T0, SIGNUP_REQUEST_LIFETIME_MINUTES - 1))).toBe(true);
  });

  it("isUsableAt is false once the request is used", () => {
    const request = issueAt(T0);
    request.consume(minutesAfter(T0, 5));
    expect(request.isUsableAt(minutesAfter(T0, 6))).toBe(false);
  });

  it("isUsableAt is false at exactly expiresAt and after", () => {
    const request = issueAt(T0);
    expect(request.isUsableAt(request.expiresAt)).toBe(false);
    expect(request.isUsableAt(minutesAfter(request.expiresAt, 1))).toBe(false);
  });
});
