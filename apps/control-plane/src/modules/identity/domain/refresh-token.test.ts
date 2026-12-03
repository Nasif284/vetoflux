import { describe, expect, it } from "vitest";
import {
  decideRefresh,
  newFamilyExpiresAt,
  successorExpiresAt,
  type RefreshTokenRecord,
} from "./refresh-token.ts";
import { REFRESH_TOKEN_TTL_MS } from "./session-policy.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;

function at(offsetMs: number, base: Date = NOW): Date {
  return new Date(base.getTime() + offsetMs);
}

function record(overrides: Partial<RefreshTokenRecord> = {}): RefreshTokenRecord {
  return {
    id: "rt-1",
    userId: "user-1",
    familyId: "family-1",
    expiresAt: at(HOUR_MS),
    revokedAt: null,
    replacedById: null,
    ...overrides,
  };
}

describe("decideRefresh", () => {
  describe("rejects", () => {
    it("returns unknown when no record was found", () => {
      expect(decideRefresh(null, NOW)).toBe("unknown");
    });

    it("returns reused when the token was already rotated", () => {
      expect(decideRefresh(record({ replacedById: "rt-2" }), NOW)).toBe("reused");
    });

    it("returns reused when the rotated token is also expired", () => {
      const rotatedAndExpired = record({ replacedById: "rt-2", expiresAt: at(-1) });
      expect(decideRefresh(rotatedAndExpired, NOW)).toBe("reused");
    });

    it("returns reused when the rotated token is also revoked", () => {
      const rotatedAndRevoked = record({ replacedById: "rt-2", revokedAt: at(-1000) });
      expect(decideRefresh(rotatedAndRevoked, NOW)).toBe("reused");
    });

    it("returns reused when the rotated token is also revoked and expired", () => {
      const all = record({ replacedById: "rt-2", revokedAt: at(-1000), expiresAt: at(-1) });
      expect(decideRefresh(all, NOW)).toBe("reused");
    });

    it("returns revoked when the token was revoked", () => {
      expect(decideRefresh(record({ revokedAt: at(-1000) }), NOW)).toBe("revoked");
    });

    it("returns revoked when the revoked token is also expired", () => {
      const revokedAndExpired = record({ revokedAt: at(-2000), expiresAt: at(-1) });
      expect(decideRefresh(revokedAndExpired, NOW)).toBe("revoked");
    });

    it("returns revoked when revokedAt is in the future, because revocation is a fact", () => {
      expect(decideRefresh(record({ revokedAt: at(HOUR_MS) }), NOW)).toBe("revoked");
    });

    it("returns expired exactly at expiresAt", () => {
      expect(decideRefresh(record({ expiresAt: new Date(NOW) }), NOW)).toBe("expired");
    });

    it("returns expired after expiresAt", () => {
      expect(decideRefresh(record({ expiresAt: at(-1) }), NOW)).toBe("expired");
    });
  });

  describe("accepts", () => {
    it("returns rotate 1 ms before expiresAt", () => {
      expect(decideRefresh(record({ expiresAt: at(1) }), NOW)).toBe("rotate");
    });

    it("returns rotate for a live, unrevoked, unreplaced token", () => {
      expect(decideRefresh(record(), NOW)).toBe("rotate");
    });
  });
});

describe("newFamilyExpiresAt", () => {
  it("expires a new family 14 days after sign-in", () => {
    expect(newFamilyExpiresAt(NOW).getTime()).toBe(NOW.getTime() + REFRESH_TOKEN_TTL_MS);
  });

  it("does not change the date it was given", () => {
    const now = new Date(NOW);
    newFamilyExpiresAt(now).setTime(0);
    expect(now.getTime()).toBe(NOW.getTime());
  });
});

describe("successorExpiresAt", () => {
  it("keeps the expiry of the token it replaces", () => {
    const original = record({ expiresAt: at(3 * HOUR_MS) });
    expect(successorExpiresAt(original).getTime()).toBe(original.expiresAt.getTime());
  });

  it("never gives a successor more time than the original", () => {
    const original = record({ expiresAt: at(HOUR_MS) });
    const successor = successorExpiresAt(original);
    expect(successor.getTime() - NOW.getTime()).toBe(HOUR_MS);
    expect(successor.getTime() - NOW.getTime()).toBeLessThan(REFRESH_TOKEN_TTL_MS);
  });

  it("returns a new Date object so changing it does not change the record", () => {
    const original = record({ expiresAt: at(HOUR_MS) });
    const before = original.expiresAt.getTime();
    const successor = successorExpiresAt(original);
    expect(successor).not.toBe(original.expiresAt);
    successor.setTime(0);
    expect(original.expiresAt.getTime()).toBe(before);
  });
});
