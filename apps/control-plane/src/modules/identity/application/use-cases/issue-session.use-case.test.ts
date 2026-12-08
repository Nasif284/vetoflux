import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import {
  REFRESH_FAMILY_LIFETIME_DAYS,
  REFRESH_TOKEN_LIFETIME_DAYS,
  RefreshToken,
  USER_AGENT_MAX_LENGTH,
} from "../../domain/entities/refresh-token.entity.ts";
import { TokenHash } from "../../domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import { IssueSession } from "./issue-session.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10");
const ACCESS_TTL_SECONDS = 900;

function daysAfter(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86_400_000);
}

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: ACCESS_TTL_SECONDS });
  const ids = new SequentialIdGenerator();
  const issueSession = new IssueSession({ tokens, accessTokens, ids, clock });

  function run(
    input: { ip?: string | null; userAgent?: string | null; emailVerified?: boolean } = {},
  ) {
    return transaction.asUser(USER_ID, (repositories) =>
      issueSession.execute({
        userId: USER_ID,
        emailVerified: input.emailVerified ?? false,
        ip: input.ip === undefined ? "203.0.113.7" : input.ip,
        userAgent: input.userAgent === undefined ? "Mozilla/5.0" : input.userAgent,
        repositories,
      }),
    );
  }

  function storedTokens(): RefreshToken[] {
    return [...store.refreshTokens.values()];
  }

  function onlyStoredToken(): RefreshToken {
    const [token, ...others] = storedTokens();
    if (token === undefined || others.length > 0) {
      throw new Error("expected exactly one stored refresh token");
    }
    return token;
  }

  return { store, clock, tokens, accessTokens, ids, run, storedTokens, onlyStoredToken };
}

describe("IssueSession", () => {
  it("writes no refresh token when signing the access token fails", async () => {
    const { store, accessTokens, run } = setup();
    const failure = new Error("signing key unavailable");
    accessTokens.failWith(failure);

    await expect(run()).rejects.toBe(failure);

    expect(store.refreshTokens.size).toBe(0);
  });

  it("propagates a refresh-token insert failure and signs no access token", async () => {
    const { store, accessTokens, run } = setup();
    // The fake factory's first token hash is 32 bytes of 1, so this row collides with it.
    store.refreshTokens.set(
      "existing",
      RefreshToken.issue({
        id: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99",
        userId: USER_ID,
        tokenHash: TokenHash.create(new Uint8Array(32).fill(1)),
        familyId: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f98",
        familyExpiresAt: daysAfter(T0, 30),
        ip: null,
        userAgent: null,
        now: T0,
      }),
    );

    await expect(run()).rejects.toThrow("unique violation");

    expect(accessTokens.signed).toHaveLength(0);
    expect(store.refreshTokens.size).toBe(1);
  });

  it("stores only the hash of the refresh token, never its value", async () => {
    const { tokens, run, onlyStoredToken } = setup();

    const session = await run();

    const stored = onlyStoredToken();
    const issued = tokens.issued[0];
    expect(issued).toBeDefined();
    expect(stored.tokenHash.toBytes()).toEqual(issued?.hash.toBytes());
    expect(session.refreshToken.value).toBe(issued?.value);
    const storedFields = [
      stored.id,
      stored.userId.value,
      stored.familyId,
      stored.ip,
      stored.userAgent,
      stored.replacedById,
      Array.from(stored.tokenHash.toBytes()).join(","),
    ].filter((field): field is string => typeof field === "string");
    for (const field of storedFields) {
      expect(field).not.toContain(session.refreshToken.value);
    }
  });

  it("starts a new family each time: two sessions for one user get different family ids and different token ids", async () => {
    const { run, storedTokens } = setup();

    const first = await run();
    const second = await run();

    expect(first.familyId).not.toBe(second.familyId);
    const [firstRow, secondRow] = storedTokens();
    expect(storedTokens()).toHaveLength(2);
    expect(firstRow?.id).not.toBe(secondRow?.id);
    expect(firstRow?.familyId).toBe(first.familyId);
    expect(secondRow?.familyId).toBe(second.familyId);
  });

  it("the new token expires in 14 days and its family in 30 days", async () => {
    const { run, onlyStoredToken } = setup();

    await run();

    const stored = onlyStoredToken();
    expect(stored.expiresAt).toEqual(daysAfter(T0, REFRESH_TOKEN_LIFETIME_DAYS));
    expect(stored.familyExpiresAt).toEqual(daysAfter(T0, REFRESH_FAMILY_LIFETIME_DAYS));
    expect(stored.createdAt).toEqual(T0);
  });

  it("signs the access token for the user and the new family", async () => {
    const { accessTokens, run } = setup();

    const session = await run();

    expect(accessTokens.signed).toHaveLength(1);
    const claims = accessTokens.signed[0];
    expect(claims?.userId.equals(USER_ID)).toBe(true);
    expect(claims?.sessionFamilyId).toBe(session.familyId);
  });

  it("signs emailVerified exactly as given, true and false", async () => {
    const { accessTokens, run } = setup();

    await run({ emailVerified: true });
    await run({ emailVerified: false });

    expect(accessTokens.signed.map((claims) => claims.emailVerified)).toEqual([true, false]);
  });

  it("returns the refresh token value and expiry and the access token and expiry", async () => {
    const { tokens, run } = setup();

    const session = await run();

    expect(session.refreshToken).toEqual({
      value: tokens.issued[0]?.value,
      expiresAt: daysAfter(T0, REFRESH_TOKEN_LIFETIME_DAYS),
    });
    expect(session.accessToken).toEqual({
      token: "access-token-1",
      expiresAt: new Date(T0.getTime() + ACCESS_TTL_SECONDS * 1000),
    });
  });

  it("keeps the client ip and the user agent cut to 500 characters", async () => {
    const { run, onlyStoredToken } = setup();

    await run({ ip: "198.51.100.4", userAgent: "a".repeat(USER_AGENT_MAX_LENGTH + 50) });

    const stored = onlyStoredToken();
    expect(stored.ip).toBe("198.51.100.4");
    expect(stored.userAgent).toBe("a".repeat(USER_AGENT_MAX_LENGTH));
  });

  it("keeps a missing ip and a missing user agent as null", async () => {
    const { run, onlyStoredToken } = setup();

    await run({ ip: null, userAgent: null });

    const stored = onlyStoredToken();
    expect(stored.ip).toBeNull();
    expect(stored.userAgent).toBeNull();
  });

  it("the refresh token row belongs to the user", async () => {
    const { run, onlyStoredToken } = setup();

    await run();

    expect(onlyStoredToken().userId.equals(USER_ID)).toBe(true);
  });
});
