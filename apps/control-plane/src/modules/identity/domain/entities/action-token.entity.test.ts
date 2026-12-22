import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ActionTokenPurpose } from "../value-objects/action-token-purpose.value-object.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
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
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");

function minutesAfter(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

function issueAt(
  now: Date,
  purpose: ActionTokenPurpose = PASSWORD_RESET,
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
  it("exposes the lifetime as 30 minutes for password_reset", () => {
    expect(ACTION_TOKEN_LIFETIME_MINUTES).toEqual({ password_reset: 30 });
  });

  it("issues an unused token with its fields", () => {
    const token = issueAt(T0);
    expect(token.id).toBe(TOKEN_ID);
    expect(token.userId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(token.purpose.value).toBe("password_reset");
    expect(token.tokenHash.toBytes()).toEqual(new Uint8Array(32).fill(7));
    expect(token.requestedIp).toBe("203.0.113.9");
    expect(token.usedAt).toBeNull();
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("keeps a null requested ip as null", () => {
    expect(issueAt(T0, PASSWORD_RESET, null).requestedIp).toBeNull();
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

  describe("ActionToken refuses a used token and an expired token", () => {
    it("refuses a token that is already used", () => {
      const token = issueAt(T0);
      token.consume(PASSWORD_RESET, minutesAfter(T0, 1));
      expectTokenInvalid(() => {
        token.consume(PASSWORD_RESET, minutesAfter(T0, 2));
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

    it("a second consume keeps the first usedAt", () => {
      const token = issueAt(T0);
      const first = minutesAfter(T0, 1);
      token.consume(PASSWORD_RESET, first);
      expectTokenInvalid(() => {
        token.consume(PASSWORD_RESET, minutesAfter(T0, 2));
      });
      expect(token.usedAt?.toISOString()).toBe(first.toISOString());
    });

    it("gives the same message for a used and an expired token", () => {
      const used = issueAt(T0);
      used.consume(PASSWORD_RESET, minutesAfter(T0, 1));
      const usedError = expectTokenInvalid(() => {
        used.consume(PASSWORD_RESET, minutesAfter(T0, 2));
      });

      const expired = issueAt(T0, PASSWORD_RESET);
      const expiredError = expectTokenInvalid(() => {
        expired.consume(PASSWORD_RESET, expired.expiresAt);
      });

      expect(expiredError.message).toBe(usedError.message);
    });
  });

  it("date getters return copies that cannot change the token", () => {
    const token = issueAt(T0);
    token.consume(PASSWORD_RESET, minutesAfter(T0, 1));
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
    token.consume(PASSWORD_RESET, consumedAt);
    now.setFullYear(2000);
    consumedAt.setFullYear(2000);
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
    expect(token.usedAt?.toISOString()).toBe(minutesAfter(T0, 1).toISOString());
  });

  it("ActionToken.restore keeps every stored field", () => {
    const userId = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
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
    const expiresAt = minutesAfter(T0, 30);
    const usedAt = minutesAfter(T0, 5);
    const createdAt = new Date(T0.getTime());
    const token = ActionToken.restore({
      id: TOKEN_ID,
      userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
      purpose: PASSWORD_RESET,
      tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
      expiresAt,
      usedAt,
      requestedIp: null,
      createdAt,
    });
    expiresAt.setFullYear(2000);
    usedAt.setFullYear(2000);
    createdAt.setFullYear(2000);
    expect(token.expiresAt.toISOString()).toBe(minutesAfter(T0, 30).toISOString());
    expect(token.usedAt?.toISOString()).toBe(minutesAfter(T0, 5).toISOString());
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("ActionToken.isUsableAt is false for a used token and at exactly expiresAt, and does not consume", () => {
    const token = issueAt(T0);
    const expiresAt = minutesAfter(T0, 30);

    expect(token.isUsableAt(PASSWORD_RESET, minutesAfter(T0, 29))).toBe(true);
    expect(token.isUsableAt(PASSWORD_RESET, expiresAt)).toBe(false);
    expect(token.isUsableAt(PASSWORD_RESET, minutesAfter(T0, 31))).toBe(false);
    expect(token.usedAt).toBeNull();

    token.consume(PASSWORD_RESET, minutesAfter(T0, 5));

    expect(token.isUsableAt(PASSWORD_RESET, minutesAfter(T0, 6))).toBe(false);
  });

  it("ActionToken.isUsableAt does not consume: the token can still be used afterwards", () => {
    const token = issueAt(T0);

    expect(token.isUsableAt(PASSWORD_RESET, minutesAfter(T0, 1))).toBe(true);
    expect(token.isUsableAt(PASSWORD_RESET, minutesAfter(T0, 1))).toBe(true);
    expect(token.usedAt).toBeNull();
    token.consume(PASSWORD_RESET, minutesAfter(T0, 2));
    expect(token.usedAt).toEqual(minutesAfter(T0, 2));
  });
});
