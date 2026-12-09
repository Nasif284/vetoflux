import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  REFRESH_FAMILY_LIFETIME_DAYS,
  REFRESH_TOKEN_LIFETIME_DAYS,
  RefreshToken,
  USER_AGENT_MAX_LENGTH,
} from "./refresh-token.entity.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectInternalError(fn: () => unknown): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe("VF_INTERNAL");
}

const T0 = new Date("2026-12-08T10:00:00Z");
const TOKEN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const NEXT_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02";
const FAMILY_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f03";

function daysAfter(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86_400_000);
}

function issueAt(
  now: Date,
  overrides: { familyExpiresAt?: Date; userAgent?: string | null; ip?: string | null } = {},
): RefreshToken {
  return RefreshToken.issue({
    id: TOKEN_ID,
    userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    tokenHash: TokenHash.create(new Uint8Array(32).fill(7)),
    familyId: FAMILY_ID,
    familyExpiresAt: overrides.familyExpiresAt ?? RefreshToken.familyExpiresAtFor(now),
    ip: overrides.ip === undefined ? "203.0.113.9" : overrides.ip,
    userAgent: overrides.userAgent === undefined ? "Mozilla/5.0" : overrides.userAgent,
    now,
  });
}

describe("RefreshToken", () => {
  it("exposes the lifetimes as 14 days per token and 30 days per family", () => {
    expect(REFRESH_TOKEN_LIFETIME_DAYS).toBe(14);
    expect(REFRESH_FAMILY_LIFETIME_DAYS).toBe(30);
    expect(USER_AGENT_MAX_LENGTH).toBe(500);
  });

  it("familyExpiresAtFor is 30 days later and does not change its input", () => {
    const now = new Date(T0.getTime());
    const cap = RefreshToken.familyExpiresAtFor(now);
    expect(cap.toISOString()).toBe(daysAfter(T0, 30).toISOString());
    expect(now.toISOString()).toBe(T0.toISOString());
  });

  it("issues an active token with its fields and no replacement or revocation", () => {
    const token = issueAt(T0);
    expect(token.id).toBe(TOKEN_ID);
    expect(token.userId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(token.tokenHash.toBytes()).toEqual(new Uint8Array(32).fill(7));
    expect(token.familyId).toBe(FAMILY_ID);
    expect(token.ip).toBe("203.0.113.9");
    expect(token.userAgent).toBe("Mozilla/5.0");
    expect(token.replacedById).toBeNull();
    expect(token.revokedAt).toBeNull();
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("a token issued at the start of a family expires in 14 days", () => {
    const token = issueAt(T0);
    expect(token.expiresAt.toISOString()).toBe(daysAfter(T0, 14).toISOString());
    expect(token.familyExpiresAt.toISOString()).toBe(daysAfter(T0, 30).toISOString());
  });

  it("a token issued on day 20 of the family expires at the family cap, not 14 days later", () => {
    const cap = daysAfter(T0, 30);
    const token = issueAt(daysAfter(T0, 20), { familyExpiresAt: cap });
    expect(token.expiresAt.toISOString()).toBe(cap.toISOString());
    expect(token.expiresAt.getTime()).not.toBe(daysAfter(T0, 34).getTime());
  });

  it("refuses to issue a token into a family that has already expired", () => {
    expectInternalError(() => issueAt(daysAfter(T0, 31), { familyExpiresAt: daysAfter(T0, 30) }));
  });

  it("refuses to issue a token at exactly the family cap", () => {
    expectInternalError(() => issueAt(daysAfter(T0, 30), { familyExpiresAt: daysAfter(T0, 30) }));
  });

  it("cuts a user agent longer than 500 characters to the first 500", () => {
    const token = issueAt(T0, { userAgent: "a".repeat(600) });
    expect(token.userAgent).toBe("a".repeat(USER_AGENT_MAX_LENGTH));
  });

  it("keeps a user agent of exactly 500 characters unchanged", () => {
    const agent = "b".repeat(USER_AGENT_MAX_LENGTH);
    expect(issueAt(T0, { userAgent: agent }).userAgent).toBe(agent);
  });

  it("does not split an emoji in half when cutting the user agent", () => {
    const agent = "a".repeat(499) + "😀" + "tail";
    const token = issueAt(T0, { userAgent: agent });
    expect(token.userAgent).toBe("a".repeat(499) + "😀");
    expect(Array.from(token.userAgent ?? "")).toHaveLength(USER_AGENT_MAX_LENGTH);
  });

  it("keeps a null ip and a null user agent as null", () => {
    const token = issueAt(T0, { ip: null, userAgent: null });
    expect(token.ip).toBeNull();
    expect(token.userAgent).toBeNull();
  });

  it("markReplacedBy records the replacing token", () => {
    const token = issueAt(T0);
    token.markReplacedBy(NEXT_ID);
    expect(token.replacedById).toBe(NEXT_ID);
  });

  it("markReplacedBy refuses a second rotation and keeps the first replacement", () => {
    const token = issueAt(T0);
    token.markReplacedBy(NEXT_ID);
    expectInternalError(() => {
      token.markReplacedBy("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f04");
    });
    expect(token.replacedById).toBe(NEXT_ID);
  });

  it("markReplacedBy refuses a revoked token and changes nothing", () => {
    const token = issueAt(T0);
    token.revoke(T0);
    expectInternalError(() => {
      token.markReplacedBy(NEXT_ID);
    });
    expect(token.replacedById).toBeNull();
  });

  it("markReplacedBy refuses the token's own id", () => {
    const token = issueAt(T0);
    expectInternalError(() => {
      token.markReplacedBy(TOKEN_ID);
    });
    expect(token.replacedById).toBeNull();
  });

  it("revoke sets revokedAt", () => {
    const token = issueAt(T0);
    const later = daysAfter(T0, 1);
    token.revoke(later);
    expect(token.revokedAt?.toISOString()).toBe(later.toISOString());
  });

  it("revoke keeps the first revocation time when called again", () => {
    const token = issueAt(T0);
    const first = daysAfter(T0, 1);
    token.revoke(first);
    token.revoke(daysAfter(T0, 2));
    expect(token.revokedAt?.toISOString()).toBe(first.toISOString());
  });

  it("revoke works on a token that was already replaced", () => {
    const token = issueAt(T0);
    token.markReplacedBy(NEXT_ID);
    token.revoke(daysAfter(T0, 1));
    expect(token.revokedAt?.toISOString()).toBe(daysAfter(T0, 1).toISOString());
    expect(token.replacedById).toBe(NEXT_ID);
  });

  it("date getters return copies that cannot change the token", () => {
    const token = issueAt(T0);
    token.revoke(daysAfter(T0, 1));
    const before = {
      createdAt: token.createdAt.getTime(),
      expiresAt: token.expiresAt.getTime(),
      familyExpiresAt: token.familyExpiresAt.getTime(),
      revokedAt: token.revokedAt?.getTime(),
    };
    token.createdAt.setFullYear(2000);
    token.expiresAt.setFullYear(2000);
    token.familyExpiresAt.setFullYear(2000);
    token.revokedAt?.setFullYear(2000);
    expect(token.createdAt.getTime()).toBe(before.createdAt);
    expect(token.expiresAt.getTime()).toBe(before.expiresAt);
    expect(token.familyExpiresAt.getTime()).toBe(before.familyExpiresAt);
    expect(token.revokedAt?.getTime()).toBe(before.revokedAt);
  });

  it("copies the dates it is given, so changing them later does not change the token", () => {
    const now = new Date(T0.getTime());
    const cap = daysAfter(T0, 30);
    const token = issueAt(now, { familyExpiresAt: cap });
    now.setFullYear(2000);
    cap.setFullYear(2000);
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
    expect(token.familyExpiresAt.toISOString()).toBe(daysAfter(T0, 30).toISOString());
  });

  it("RefreshToken.restore keeps every stored field", () => {
    const userId = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    const tokenHash = TokenHash.create(new Uint8Array(32).fill(9));
    // Longer than the issue-time limit: restore loads what is stored and does not cut it again.
    const longAgent = "c".repeat(USER_AGENT_MAX_LENGTH + 100);
    const token = RefreshToken.restore({
      id: TOKEN_ID,
      userId,
      tokenHash,
      familyId: FAMILY_ID,
      familyExpiresAt: daysAfter(T0, 30),
      expiresAt: daysAfter(T0, 14),
      replacedById: NEXT_ID,
      revokedAt: daysAfter(T0, 2),
      ip: "198.51.100.4",
      userAgent: longAgent,
      createdAt: T0,
    });
    expect(token.id).toBe(TOKEN_ID);
    expect(token.userId.value).toBe(userId.value);
    expect(token.tokenHash.toBytes()).toEqual(new Uint8Array(32).fill(9));
    expect(token.familyId).toBe(FAMILY_ID);
    expect(token.familyExpiresAt.toISOString()).toBe(daysAfter(T0, 30).toISOString());
    expect(token.expiresAt.toISOString()).toBe(daysAfter(T0, 14).toISOString());
    expect(token.replacedById).toBe(NEXT_ID);
    expect(token.revokedAt?.toISOString()).toBe(daysAfter(T0, 2).toISOString());
    expect(token.ip).toBe("198.51.100.4");
    expect(token.userAgent).toBe(longAgent);
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("RefreshToken.restore does not keep references to the dates it is given", () => {
    const familyExpiresAt = daysAfter(T0, 30);
    const expiresAt = daysAfter(T0, 14);
    const revokedAt = daysAfter(T0, 2);
    const createdAt = new Date(T0.getTime());
    const token = RefreshToken.restore({
      id: TOKEN_ID,
      userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
      tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
      familyId: FAMILY_ID,
      familyExpiresAt,
      expiresAt,
      replacedById: null,
      revokedAt,
      ip: null,
      userAgent: null,
      createdAt,
    });
    familyExpiresAt.setFullYear(2000);
    expiresAt.setFullYear(2000);
    revokedAt.setFullYear(2000);
    createdAt.setFullYear(2000);
    expect(token.familyExpiresAt.toISOString()).toBe(daysAfter(T0, 30).toISOString());
    expect(token.expiresAt.toISOString()).toBe(daysAfter(T0, 14).toISOString());
    expect(token.revokedAt?.toISOString()).toBe(daysAfter(T0, 2).toISOString());
    expect(token.createdAt.toISOString()).toBe(T0.toISOString());
  });
});
