import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { sameBytes } from "../../../../../test/fakes/identity/repositories/in-memory-refresh-token.repository.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import type { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { TokenHash } from "../../domain/value-objects/token-hash.value-object.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import { IssueSession, type IssuedSession } from "./issue-session.use-case.ts";
import { RefreshSession, type RefreshSessionInput } from "./refresh-session.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const ACCESS_TTL_SECONDS = 900;
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

function daysAfter(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86_400_000);
}

function setup(
  options: { lookup?: (store: InMemoryIdentityStore) => IdentityLookupRepository } = {},
) {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: ACCESS_TTL_SECONDS });
  const ids = new SequentialIdGenerator();
  const lookup = options.lookup?.(store) ?? new InMemoryIdentityLookupRepository(store);
  const issueSession = new IssueSession({ tokens, accessTokens, ids, clock });
  const refreshSession = new RefreshSession({
    lookup,
    transaction,
    tokens,
    accessTokens,
    ids,
    clock,
  });

  /** Refresh loads the user, so the session's owner must exist in the store. */
  function seedUser(): User {
    const user = User.registerWithPassword({
      id: USER_ID,
      email: EmailAddress.create("ada@example.com"),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: PasswordHash.create("$argon2id$fake$seed"),
      securityStamp: "stamp-1",
      now: T0,
    });
    store.users.set(USER_ID.value, user);
    return user;
  }
  seedUser();

  /** Signs in for real, so the starting token is one the fakes know. */
  function startSession(emailVerified = false): Promise<IssuedSession> {
    return transaction.asUser(USER_ID, (repositories) =>
      issueSession.execute({
        userId: USER_ID,
        emailVerified,
        ip: "203.0.113.7",
        userAgent: "Mozilla/5.0",
        repositories,
      }),
    );
  }

  function refresh(refreshToken: string | null, input: Partial<RefreshSessionInput> = {}) {
    return refreshSession.execute({
      refreshToken,
      ip: input.ip === undefined ? "198.51.100.20" : input.ip,
      userAgent: input.userAgent === undefined ? "Firefox/130" : input.userAgent,
    });
  }

  function storedTokens(): RefreshToken[] {
    return [...store.refreshTokens.values()];
  }

  function storedTokenFor(value: string): RefreshToken {
    const hash: TokenHash = tokens.hashOf(value);
    const found = storedTokens().find((stored) =>
      sameBytes(stored.tokenHash.toBytes(), hash.toBytes()),
    );
    if (found === undefined) {
      throw new Error(`no stored refresh token for ${value}`);
    }
    return found;
  }

  function tokensOfFamily(familyId: string): RefreshToken[] {
    return storedTokens().filter((stored) => stored.familyId === familyId);
  }

  return {
    store,
    transaction,
    clock,
    tokens,
    accessTokens,
    ids,
    startSession,
    refresh,
    seedUser,
    storedTokens,
    storedTokenFor,
    tokensOfFamily,
  };
}

describe("RefreshSession", () => {
  it("returns the user's current state", async () => {
    const { store, startSession, refresh } = setup();
    const started = await startSession();
    store.users.get(USER_ID.value)?.markEmailVerified(T0);

    const result = await refresh(started.refreshToken.value);

    expect(result.user.email.value).toBe("ada@example.com");
    expect(result.user.displayName.value).toBe("Ada Lovelace");
    expect(result.user.isEmailVerified).toBe(true);
  });

  it("fails with VF_UNAUTHENTICATED for an unknown token", async () => {
    const { transaction, accessTokens, store, startSession, refresh } = setup();
    await startSession();
    const signedBefore = accessTokens.signed.length;
    const usersBefore = transaction.usersSeen.length;

    await expect(refresh("never-issued")).rejects.toMatchObject({ code: "VF_UNAUTHENTICATED" });

    expect(transaction.usersSeen).toHaveLength(usersBefore);
    expect(accessTokens.signed).toHaveLength(signedBefore);
    expect(store.refreshTokens.size).toBe(1);
  });

  it("fails with VF_UNAUTHENTICATED without a cookie or with an empty one", async () => {
    const { transaction, accessTokens, startSession, refresh } = setup();
    await startSession();
    const signedBefore = accessTokens.signed.length;
    const usersBefore = transaction.usersSeen.length;

    await expect(refresh(null)).rejects.toMatchObject({ code: "VF_UNAUTHENTICATED" });
    await expect(refresh("")).rejects.toMatchObject({ code: "VF_UNAUTHENTICATED" });

    expect(transaction.usersSeen).toHaveLength(usersBefore);
    expect(accessTokens.signed).toHaveLength(signedBefore);
  });

  it("fails with VF_UNAUTHENTICATED when the token row vanishes after the lookup", async () => {
    const { transaction, accessTokens, store, refresh } = setup({
      lookup: (store) => {
        const lookup = new InMemoryIdentityLookupRepository(store);
        lookup.answerRefreshTokenWith(USER_ID);
        return lookup;
      },
    });

    await expect(refresh("deleted-meanwhile")).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    // The work did run, as the user the lookup named, and found no row.
    expect(transaction.usersSeen.map((id) => id.value)).toEqual([USER_ID.value]);
    expect(accessTokens.signed).toHaveLength(0);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("revokes the whole family and fails with VF_REFRESH_REUSED when a rotated token is replayed", async () => {
    const { clock, accessTokens, startSession, refresh, tokensOfFamily } = setup();
    const first = await startSession();
    await refresh(first.refreshToken.value);
    clock.advanceSeconds(60);
    const signedBefore = accessTokens.signed.length;

    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });

    const family = tokensOfFamily(first.familyId);
    expect(family).toHaveLength(2);
    for (const token of family) {
      expect(token.revokedAt?.toISOString()).toBe(clock.now().toISOString());
    }
    expect(accessTokens.signed).toHaveLength(signedBefore);
  });

  it("keeps the family revoked after the failing request (the revoke is committed)", async () => {
    const { clock, startSession, refresh, tokensOfFamily } = setup();
    const first = await startSession();
    await refresh(first.refreshToken.value);
    clock.advanceSeconds(60);
    const reuseTime = clock.now().toISOString();

    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });

    // The failure is thrown after the transaction, so the revoke was not rolled back.
    expect(tokensOfFamily(first.familyId).map((t) => t.revokedAt?.toISOString())).toEqual([
      reuseTime,
      reuseTime,
    ]);
  });

  it("the new token from before the reuse no longer works", async () => {
    const { accessTokens, startSession, refresh } = setup();
    const first = await startSession();
    const second = await refresh(first.refreshToken.value);
    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });
    const signedBefore = accessTokens.signed.length;

    // The thief's replay revoked the family, so the honest holder of the newest token is out too.
    await expect(refresh(second.session.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });

    expect(accessTokens.signed).toHaveLength(signedBefore);
  });

  it("fails for an expired token", async () => {
    const { clock, accessTokens, startSession, refresh, storedTokens } = setup();
    const first = await startSession();
    clock.advanceSeconds(15 * 86_400);
    const signedBefore = accessTokens.signed.length;

    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    const [only, ...others] = storedTokens();
    expect(others).toHaveLength(0);
    expect(only?.replacedById).toBeNull();
    expect(only?.revokedAt).toBeNull();
    expect(accessTokens.signed).toHaveLength(signedBefore);
  });

  it("fails once the family's 30-day cap has passed, even when refreshed every 13 days", async () => {
    const { clock, accessTokens, startSession, refresh, storedTokens } = setup();
    const first = await startSession();
    clock.advanceSeconds(13 * 86_400);
    const second = await refresh(first.refreshToken.value);
    clock.advanceSeconds(13 * 86_400);
    const third = await refresh(second.session.refreshToken.value);
    // Day 26. Day 30 is the cap of the family.
    clock.advanceSeconds(4 * 86_400);
    const signedBefore = accessTokens.signed.length;

    await expect(refresh(third.session.refreshToken.value)).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    expect(storedTokens()).toHaveLength(3);
    expect(accessTokens.signed).toHaveLength(signedBefore);
  });

  it("fails for a token whose family was revoked by sign-out", async () => {
    const { transaction, clock, accessTokens, startSession, refresh } = setup();
    const first = await startSession();
    await transaction.asUser(USER_ID, (repositories) =>
      repositories.refreshTokens.revokeFamily(first.familyId, clock.now()),
    );
    const signedBefore = accessTokens.signed.length;

    // A revoked token is treated like a reused one.
    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });

    expect(accessTokens.signed).toHaveLength(signedBefore);
  });

  it("revokes the family when an expired token that was already rotated is replayed", async () => {
    const { clock, startSession, refresh, tokensOfFamily } = setup();
    const first = await startSession();
    clock.advanceSeconds(86_400);
    await refresh(first.refreshToken.value);
    // Day 15: the first token has expired as well as being rotated. Reuse is checked first.
    clock.advanceSeconds(14 * 86_400);

    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });

    const family = tokensOfFamily(first.familyId);
    expect(family).toHaveLength(2);
    for (const token of family) {
      expect(token.revokedAt?.toISOString()).toBe(clock.now().toISOString());
    }
  });

  it("does not touch the user's other families on reuse", async () => {
    const { clock, startSession, refresh, tokensOfFamily } = setup();
    const attacked = await startSession();
    const other = await startSession();
    await refresh(attacked.refreshToken.value);
    clock.advanceSeconds(60);

    await expect(refresh(attacked.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });

    const untouched = tokensOfFamily(other.familyId);
    expect(untouched).toHaveLength(1);
    expect(untouched[0]?.revokedAt).toBeNull();
    // The other device can still refresh.
    const result = await refresh(other.refreshToken.value);
    expect(result.session.familyId).toBe(other.familyId);
  });

  it("rotates: old token points to the new one, same family, new 14-day expiry", async () => {
    const { clock, tokens, accessTokens, startSession, refresh, storedTokenFor, storedTokens } =
      setup();
    const first = await startSession();
    const oldToken = storedTokenFor(first.refreshToken.value);
    clock.advanceSeconds(3 * 86_400);
    const now = clock.now();

    const result = await refresh(first.refreshToken.value, {
      ip: "198.51.100.77",
      userAgent: "Safari/18",
    });

    const issued = tokens.issued.at(-1);
    expect(issued?.value).toBe(result.session.refreshToken.value);
    expect(result.session.refreshToken.value).not.toBe(first.refreshToken.value);
    const newToken = storedTokenFor(result.session.refreshToken.value);
    expect(storedTokens()).toHaveLength(2);
    expect(storedTokenFor(first.refreshToken.value).replacedById).toBe(newToken.id);
    expect(newToken.id).not.toBe(oldToken.id);
    expect(newToken.familyId).toBe(first.familyId);
    expect(newToken.userId.value).toBe(USER_ID.value);
    expect(newToken.tokenHash.toBytes()).toEqual(issued?.hash.toBytes());
    expect(newToken.familyExpiresAt.toISOString()).toBe(oldToken.familyExpiresAt.toISOString());
    expect(newToken.expiresAt.toISOString()).toBe(daysAfter(now, 14).toISOString());
    expect(newToken.createdAt.toISOString()).toBe(now.toISOString());
    expect(newToken.ip).toBe("198.51.100.77");
    expect(newToken.userAgent).toBe("Safari/18");
    expect(newToken.replacedById).toBeNull();
    expect(newToken.revokedAt).toBeNull();
    expect(result.userId.value).toBe(USER_ID.value);
    expect(result.session.familyId).toBe(first.familyId);
    expect(result.session.refreshToken.expiresAt.toISOString()).toBe(
      newToken.expiresAt.toISOString(),
    );
    expect(result.session.accessToken.token).toBe(
      `access-token-${String(accessTokens.signed.length)}`,
    );
    expect(result.session.accessToken.expiresAt.toISOString()).toBe(
      new Date(now.getTime() + ACCESS_TTL_SECONDS * 1000).toISOString(),
    );
  });

  it("the rotated token keeps the family's 30-day cap: its expiry is cut to the cap", async () => {
    const { clock, startSession, refresh, storedTokenFor } = setup();
    const first = await startSession();
    clock.advanceSeconds(13 * 86_400);
    const second = await refresh(first.refreshToken.value);
    clock.advanceSeconds(13 * 86_400);

    // Day 26: 14 days later would be day 40, but the family ends on day 30.
    const third = await refresh(second.session.refreshToken.value);

    const cap = daysAfter(T0, 30).toISOString();
    expect(third.session.refreshToken.expiresAt.toISOString()).toBe(cap);
    const stored = storedTokenFor(third.session.refreshToken.value);
    expect(stored.expiresAt.toISOString()).toBe(cap);
    expect(stored.familyExpiresAt.toISOString()).toBe(cap);
  });

  it("writes nothing when signing the new access token fails", async () => {
    const { accessTokens, startSession, refresh, storedTokens } = setup();
    const first = await startSession();
    const failure = new Error("signing key unavailable");
    accessTokens.failWith(failure);

    await expect(refresh(first.refreshToken.value)).rejects.toBe(failure);

    const [only, ...others] = storedTokens();
    expect(others).toHaveLength(0);
    expect(only?.replacedById).toBeNull();
    expect(only?.revokedAt).toBeNull();
  });

  it("signs the access token for the user and the same family", async () => {
    const { accessTokens, startSession, refresh } = setup();
    const first = await startSession();

    await refresh(first.refreshToken.value);

    const claims = accessTokens.signed.at(-1);
    expect(accessTokens.signed).toHaveLength(2);
    expect(claims?.userId.value).toBe(USER_ID.value);
    expect(claims?.sessionFamilyId).toBe(first.familyId);
  });

  it("refresh after verifying signs emailVerified true for the same family", async () => {
    const { store, accessTokens, startSession, refresh } = setup();
    const first = await startSession(false);
    expect(accessTokens.signed.at(-1)?.emailVerified).toBe(false);
    // The user verifies their email between sign-in and the refresh.
    store.users.get(USER_ID.value)?.markEmailVerified(T0);

    await refresh(first.refreshToken.value);

    const claims = accessTokens.signed.at(-1);
    expect(accessTokens.signed).toHaveLength(2);
    expect(claims?.emailVerified).toBe(true);
    expect(claims?.sessionFamilyId).toBe(first.familyId);
  });

  it("refresh for an unverified user signs emailVerified false", async () => {
    const { accessTokens, startSession, refresh } = setup();
    const first = await startSession(false);

    await refresh(first.refreshToken.value);

    expect(accessTokens.signed).toHaveLength(2);
    expect(accessTokens.signed.at(-1)?.emailVerified).toBe(false);
  });

  it("refuses with VF_UNAUTHENTICATED and rotates nothing when the user no longer exists", async () => {
    const { store, accessTokens, startSession, refresh, storedTokens } = setup();
    const first = await startSession();
    store.users.delete(USER_ID.value);
    const signedBefore = accessTokens.signed.length;

    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    const [only, ...others] = storedTokens();
    expect(others).toHaveLength(0);
    expect(only?.replacedById).toBeNull();
    expect(only?.revokedAt).toBeNull();
    expect(accessTokens.signed).toHaveLength(signedBefore);
  });

  it("runs the work as the token's owner", async () => {
    const { transaction, startSession, refresh } = setup();
    const first = await startSession();
    const usersBefore = transaction.usersSeen.length;

    await refresh(first.refreshToken.value);

    expect(transaction.usersSeen.slice(usersBefore).map((id) => id.value)).toEqual([USER_ID.value]);
  });

  it("the new token can be refreshed in turn", async () => {
    const { clock, startSession, refresh, storedTokenFor, storedTokens } = setup();
    const a = await startSession();
    clock.advanceSeconds(3600);
    const b = await refresh(a.refreshToken.value);
    clock.advanceSeconds(3600);

    const c = await refresh(b.session.refreshToken.value);

    expect(c.session.familyId).toBe(a.familyId);
    expect(c.session.refreshToken.value).not.toBe(b.session.refreshToken.value);
    expect(storedTokens()).toHaveLength(3);
    const storedB = storedTokenFor(b.session.refreshToken.value);
    expect(storedTokenFor(a.refreshToken.value).replacedById).toBe(storedB.id);
    expect(storedB.replacedById).toBe(storedTokenFor(c.session.refreshToken.value).id);
  });
});
