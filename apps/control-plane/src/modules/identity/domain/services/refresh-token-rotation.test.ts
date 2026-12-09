import { describe, expect, it } from "vitest";
import { RefreshToken } from "../entities/refresh-token.entity.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { RefreshTokenRotation } from "./refresh-token-rotation.ts";

const T0 = new Date("2026-12-08T10:00:00Z");

function daysAfter(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86_400_000);
}

function issueAt(now: Date, familyExpiresAt: Date): RefreshToken {
  return RefreshToken.issue({
    id: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01",
    userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    tokenHash: TokenHash.create(new Uint8Array(32).fill(7)),
    familyId: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f03",
    familyExpiresAt,
    ip: null,
    userAgent: null,
    now,
  });
}

function freshToken(): RefreshToken {
  return issueAt(T0, RefreshToken.familyExpiresAtFor(T0));
}

describe("RefreshTokenRotation", () => {
  it("RefreshTokenRotation returns rotate for an active token", () => {
    expect(RefreshTokenRotation.decide(freshToken(), daysAfter(T0, 1))).toBe("rotate");
  });

  it("RefreshTokenRotation returns rotate one millisecond before expires_at", () => {
    const token = freshToken();
    const justBefore = new Date(token.expiresAt.getTime() - 1);
    expect(RefreshTokenRotation.decide(token, justBefore)).toBe("rotate");
  });

  it("RefreshTokenRotation returns expired at exactly expires_at", () => {
    const token = freshToken();
    expect(RefreshTokenRotation.decide(token, token.expiresAt)).toBe("expired");
  });

  it("RefreshTokenRotation returns expired after expires_at", () => {
    expect(RefreshTokenRotation.decide(freshToken(), daysAfter(T0, 15))).toBe("expired");
  });

  it("RefreshTokenRotation returns reused for a replaced token, even when it is also expired", () => {
    const token = freshToken();
    token.markReplacedBy("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
    expect(RefreshTokenRotation.decide(token, daysAfter(T0, 20))).toBe("reused");
  });

  it("RefreshTokenRotation returns reused for a replaced token that is still valid", () => {
    const token = freshToken();
    token.markReplacedBy("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
    expect(RefreshTokenRotation.decide(token, daysAfter(T0, 1))).toBe("reused");
  });

  it("RefreshTokenRotation returns reused for a revoked token", () => {
    const token = freshToken();
    token.revoke(daysAfter(T0, 1));
    expect(RefreshTokenRotation.decide(token, daysAfter(T0, 2))).toBe("reused");
  });

  it("RefreshTokenRotation returns reused for a revoked token that is also expired", () => {
    const token = freshToken();
    token.revoke(daysAfter(T0, 1));
    expect(RefreshTokenRotation.decide(token, daysAfter(T0, 20))).toBe("reused");
  });

  it("RefreshTokenRotation stops a token at the 30 day family cap, not 14 days after it was issued", () => {
    const cap = RefreshToken.familyExpiresAtFor(T0);
    const token = issueAt(daysAfter(T0, 20), cap);
    expect(token.expiresAt.toISOString()).toBe(cap.toISOString());
    expect(RefreshTokenRotation.decide(token, new Date(cap.getTime() - 1))).toBe("rotate");
    expect(RefreshTokenRotation.decide(token, cap)).toBe("expired");
    expect(RefreshTokenRotation.decide(token, daysAfter(T0, 34))).toBe("expired");
  });
});
