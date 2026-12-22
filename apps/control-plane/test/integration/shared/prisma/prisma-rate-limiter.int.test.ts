import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { sha256 } from "@vetoflux/crypto";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { RateLimitScopes } from "../../../../src/modules/workspaces/domain/enums/rate-limit-scope.enum.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { PrismaRateLimiter } from "../../../../src/shared/infrastructure/prisma/prisma-rate-limiter.ts";
import { FixedClock } from "../../../fakes/shared/services/fixed-clock.ts";

const SCOPE = RateLimitScopes.INVITE_PREVIEW_BY_IP;
const OTHER_SCOPE = RateLimitScopes.INVITE_SIGN_UP_BY_IP;
const IP = "203.0.113.7";
const OTHER_IP = "203.0.113.8";
const WINDOW_SECONDS = 600;
// 10:03:20 UTC: 400 seconds before the 600-second window that started at 10:00:00 ends.
const NOW = new Date("2026-12-22T10:03:20.000Z");
const RETRY_AFTER_SECONDS = 400;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

interface StoredCounter {
  keyHex: string;
  hits: number;
  rowText: string;
}

function readCounters(admin: PrismaClient): Promise<StoredCounter[]> {
  return admin.$queryRaw<StoredCounter[]>`
    SELECT encode(key_hash, 'hex') AS "keyHex", hits AS "hits", t::text AS "rowText"
    FROM rate_limit_counters t ORDER BY key_hash`;
}

describe("PrismaRateLimiter", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let limiter: PrismaRateLimiter;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"), 4);
    limiter = new PrismaRateLimiter(app, new FixedClock(NOW));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE rate_limit_counters`;
  });

  it("PrismaRateLimiter stores only key hashes; a request that fails afterwards still counts", async () => {
    const hit = { scope: SCOPE, subject: IP, limit: 5, windowSeconds: WINDOW_SECONDS };

    await expect(limiter.hit(hit)).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
    });

    const stored = await readCounters(admin);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.keyHex).toBe(hex(sha256(`${SCOPE}|${IP}`)));
    expect(stored[0]?.rowText).not.toContain(IP);
    expect(stored[0]?.rowText).not.toContain(SCOPE);

    const failure = new Error("request failed after the rate limit hit");
    await expect(
      app.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1`;
        await limiter.hit(hit);
        throw failure;
      }),
    ).rejects.toBe(failure);

    const after = await readCounters(admin);
    expect(after).toHaveLength(1);
    expect(after[0]?.hits).toBe(2);
  });

  it("allows up to the limit and refuses after; scopes and subjects are counted apart", async () => {
    const hit = { scope: SCOPE, subject: IP, limit: 2, windowSeconds: WINDOW_SECONDS };

    expect(await limiter.hit(hit)).toEqual({
      allowed: true,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
    });
    expect(await limiter.hit(hit)).toEqual({
      allowed: true,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
    });
    expect(await limiter.hit(hit)).toEqual({
      allowed: false,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
    });
    expect(await limiter.hit(hit)).toEqual({
      allowed: false,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
    });

    expect(await limiter.hit({ ...hit, subject: OTHER_IP })).toEqual({
      allowed: true,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
    });
    expect(await limiter.hit({ ...hit, scope: OTHER_SCOPE })).toEqual({
      allowed: true,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
    });
    expect(await readCounters(admin)).toHaveLength(3);
  });

  it("a database error is VF_DEPENDENCY_UNAVAILABLE, never allowed", async () => {
    const raising = limiter.hit({
      scope: SCOPE,
      subject: IP,
      limit: 0,
      windowSeconds: WINDOW_SECONDS,
    });
    await expect(raising).rejects.toMatchObject({ code: "VF_DEPENDENCY_UNAVAILABLE" });

    const unreachableUrl = new URL(requireUrl(urls, "s4_app"));
    unreachableUrl.port = "1";
    const unreachable = connect(unreachableUrl.toString(), 1);
    const disconnected = new PrismaRateLimiter(unreachable, new FixedClock(NOW)).hit({
      scope: SCOPE,
      subject: IP,
      limit: 5,
      windowSeconds: WINDOW_SECONDS,
    });
    await expect(disconnected).rejects.toMatchObject({ code: "VF_DEPENDENCY_UNAVAILABLE" });
  });

  it("retryAfterSeconds counts the seconds to the end of the current window", async () => {
    const clock = new FixedClock(new Date("2026-12-22T10:59:59.200Z"));
    const hourly = new PrismaRateLimiter(app, clock);
    const hit = { scope: SCOPE, subject: IP, limit: 3, windowSeconds: 3600 };

    expect(await hourly.hit(hit)).toEqual({ allowed: true, retryAfterSeconds: 1 });

    clock.advanceSeconds(0.8);
    expect(await hourly.hit(hit)).toEqual({ allowed: true, retryAfterSeconds: 3600 });

    clock.advanceSeconds(1);
    expect(await hourly.hit(hit)).toEqual({ allowed: true, retryAfterSeconds: 3599 });
  });

  it("a refused hit tells when the window ends, for any subject alike", async () => {
    const hit = { scope: SCOPE, subject: "unknown@example.com", limit: 1, windowSeconds: 3600 };

    expect(await limiter.hit(hit)).toEqual({ allowed: true, retryAfterSeconds: 3400 });
    expect(await limiter.hit(hit)).toEqual({ allowed: false, retryAfterSeconds: 3400 });
    expect(await limiter.hit({ ...hit, subject: "owner@example.com" })).toEqual({
      allowed: true,
      retryAfterSeconds: 3400,
    });
  });
});
