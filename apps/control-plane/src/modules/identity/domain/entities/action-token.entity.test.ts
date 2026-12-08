import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ActionTokenPurpose } from "../value-objects/action-token-purpose.value-object.ts";
import { TokenHash } from "../value-objects/token-hash.value-object.ts";
import { UserId } from "../value-objects/user-id.value-object.ts";
import { ACTION_TOKEN_LIFETIME_MINUTES, ActionToken } from "./action-token.entity.ts";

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
const TOKEN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const EMAIL_VERIFY = ActionTokenPurpose.create("email_verify");
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");

function minutesAfter(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

function issueAt(
  now: Date,
  purpose: ActionTokenPurpose = EMAIL_VERIFY,
  requestedIp: string | null = "203.0.113.9",
): ActionToken {
  return ActionToken.issue({
    id: TOKEN_ID,
    userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    purpose,
    tokenHash: TokenHash.create(new Uint8Array(32).fill(7)),
    requestedIp,
    now,
  });
}

describe("ActionToken", () => {
  it("exposes the lifetimes as 1440 minutes for email_verify and 30 for password_reset", () => {
    expect(ACTION_TOKEN_LIFETIME_MINUTES).toEqual({ email_verify: 1440, password_reset: 30 });
  });

  it("issues an unused token with its fields", () => {
    const token = issueAt(T0);
    expect(token.id).toBe(TOKEN_ID);
    expect(token.userId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(token.purpose.value).toBe("email_verify");
    expect(token.tokenHash.toBytes()).toEqual(new Uint8Array(32).fill(7));
    expect(token.requestedIp).toBe("203.0.113.9");
    expect(token.usedAt).toBeNull();
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("keeps a null requested ip as null", () => {
    expect(issueAt(T0, EMAIL_VERIFY, null).requestedIp).toBeNull();
  });

  it("an email_verify token lasts 24 hours", () => {
    const token = issueAt(T0, EMAIL_VERIFY);
    expect(token.expiresAt.toISOString()).toBe(minutesAfter(T0, 24 * 60).toISOString());
  });

  it("a password_reset token lasts 30 minutes", () => {
    const token = issueAt(T0, PASSWORD_RESET);
    expect(token.expiresAt.toISOString()).toBe(minutesAfter(T0, 30).toISOString());
  });

  it("consume one millisecond before expiry works and sets usedAt", () => {
    const token = issueAt(T0, PASSWORD_RESET);
    const almost = new Date(token.expiresAt.getTime() - 1);
    token.consume(PASSWORD_RESET, almost);
    expect(token.usedAt?.toISOString()).toBe(almost.toISOString());
  });

  describe("ActionToken refuses a used token, an expired token and the wrong purpose", () => {
    it("refuses a token that is already used", () => {
      const token = issueAt(T0);
      token.consume(EMAIL_VERIFY, minutesAfter(T0, 1));
      expectTokenInvalid(() => {
        token.consume(EMAIL_VERIFY, minutesAfter(T0, 2));
      });
    });

    it("refuses at exactly expiresAt and leaves it unused", () => {
      const token = issueAt(T0, PASSWORD_RESET);
      expectTokenInvalid(() => {
        token.consume(PASSWORD_RESET, token.expiresAt);
      });
      expect(token.usedAt).toBeNull();
    });

    it("refuses after expiresAt", () => {
      const token = issueAt(T0, PASSWORD_RESET);
      expectTokenInvalid(() => {
        token.consume(PASSWORD_RESET, minutesAfter(T0, 31));
      });
      expect(token.usedAt).toBeNull();
    });

    it("refuses the wrong purpose", () => {
      const token = issueAt(T0, EMAIL_VERIFY);
      expectTokenInvalid(() => {
        token.consume(PASSWORD_RESET, minutesAfter(T0, 1));
      });
    });

    it("a wrong purpose does not mark it used, so the right purpose still works", () => {
      const token = issueAt(T0, EMAIL_VERIFY);
      expectTokenInvalid(() => {
        token.consume(PASSWORD_RESET, minutesAfter(T0, 1));
      });
      expect(token.usedAt).toBeNull();
      const later = minutesAfter(T0, 2);
      token.consume(EMAIL_VERIFY, later);
      expect(token.usedAt?.toISOString()).toBe(later.toISOString());
    });

    it("a second consume keeps the first usedAt", () => {
      const token = issueAt(T0);
      const first = minutesAfter(T0, 1);
      token.consume(EMAIL_VERIFY, first);
      expectTokenInvalid(() => {
        token.consume(EMAIL_VERIFY, minutesAfter(T0, 2));
      });
      expect(token.usedAt?.toISOString()).toBe(first.toISOString());
    });

    it("gives the same message for a used, an expired and a wrong-purpose token", () => {
      const used = issueAt(T0);
      used.consume(EMAIL_VERIFY, minutesAfter(T0, 1));
      const usedError = expectTokenInvalid(() => {
        used.consume(EMAIL_VERIFY, minutesAfter(T0, 2));
      });

      const expired = issueAt(T0, PASSWORD_RESET);
      const expiredError = expectTokenInvalid(() => {
        expired.consume(PASSWORD_RESET, expired.expiresAt);
      });

      const wrong = issueAt(T0, EMAIL_VERIFY);
      const wrongError = expectTokenInvalid(() => {
        wrong.consume(PASSWORD_RESET, minutesAfter(T0, 1));
      });

      expect(expiredError.message).toBe(usedError.message);
      expect(wrongError.message).toBe(usedError.message);
    });
  });

  it("date getters return copies that cannot change the token", () => {
    const token = issueAt(T0);
    token.consume(EMAIL_VERIFY, minutesAfter(T0, 1));
    const before = {
      createdAt: token.createdAt.getTime(),
      expiresAt: token.expiresAt.getTime(),
      usedAt: token.usedAt?.getTime(),
    };
    token.createdAt.setFullYear(2000);
    token.expiresAt.setFullYear(2000);
    token.usedAt?.setFullYear(2000);
    expect(token.createdAt.getTime()).toBe(before.createdAt);
    expect(token.expiresAt.getTime()).toBe(before.expiresAt);
    expect(token.usedAt?.getTime()).toBe(before.usedAt);
  });

  it("copies the dates it is given, so changing them later does not change the token", () => {
    const now = new Date(T0.getTime());
    const token = issueAt(now);
    const consumedAt = minutesAfter(T0, 1);
    token.consume(EMAIL_VERIFY, consumedAt);
    now.setFullYear(2000);
    consumedAt.setFullYear(2000);
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
    expect(token.usedAt?.toISOString()).toBe(minutesAfter(T0, 1).toISOString());
  });

  it("ActionToken.restore keeps every stored field", () => {
    const userId = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    // A lifetime that issue() would never give: restore loads what is stored and does not recompute it.
    const token = ActionToken.restore({
      id: TOKEN_ID,
      userId,
      purpose: PASSWORD_RESET,
      tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
      expiresAt: minutesAfter(T0, 600),
      usedAt: minutesAfter(T0, 5),
      requestedIp: "198.51.100.4",
      createdAt: T0,
    });
    expect(token.id).toBe(TOKEN_ID);
    expect(token.userId.value).toBe(userId.value);
    expect(token.purpose.value).toBe("password_reset");
    expect(token.tokenHash.toBytes()).toEqual(new Uint8Array(32).fill(9));
    expect(token.expiresAt.toISOString()).toBe(minutesAfter(T0, 600).toISOString());
    expect(token.usedAt?.toISOString()).toBe(minutesAfter(T0, 5).toISOString());
    expect(token.requestedIp).toBe("198.51.100.4");
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("ActionToken.restore does not keep references to the dates it is given", () => {
    const expiresAt = minutesAfter(T0, 1440);
    const usedAt = minutesAfter(T0, 5);
    const createdAt = new Date(T0.getTime());
    const token = ActionToken.restore({
      id: TOKEN_ID,
      userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
      purpose: EMAIL_VERIFY,
      tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
      expiresAt,
      usedAt,
      requestedIp: null,
      createdAt,
    });
    expiresAt.setFullYear(2000);
    usedAt.setFullYear(2000);
    createdAt.setFullYear(2000);
    expect(token.expiresAt.toISOString()).toBe(minutesAfter(T0, 1440).toISOString());
    expect(token.usedAt?.toISOString()).toBe(minutesAfter(T0, 5).toISOString());
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });
});
