import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import type { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import { IssueSessionUseCase } from "./issue-session.use-case.ts";
import type { IssuedSession } from "../ports/use-cases/issue-session.use-case.port.ts";
import { RefreshSessionUseCase } from "./refresh-session.use-case.ts";
import { SignOutUseCase } from "./sign-out.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const ACCESS_TTL_SECONDS = 900;
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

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
  const issueSession = new IssueSessionUseCase({ tokens, accessTokens, ids, clock });
  const refreshSession = new RefreshSessionUseCase({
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

  const signOut = new SignOutUseCase({ lookup, transaction, tokens, clock });

  function startSession(): Promise<IssuedSession> {
    return transaction.asUser(USER_ID, (repositories) =>
      issueSession.execute({
        userId: USER_ID,
        ip: "203.0.113.7",
        userAgent: "Mozilla/5.0",
        repositories,
      }),
    );
  }

  function refresh(refreshToken: string | null) {
    return refreshSession.execute({
      refreshToken,
      ip: "198.51.100.20",
      userAgent: "Firefox/130",
    });
  }

  function storedTokens(): RefreshToken[] {
    return [...store.refreshTokens.values()];
  }

  function tokensOfFamily(familyId: string): RefreshToken[] {
    return storedTokens().filter((stored) => stored.familyId === familyId);
  }

  return {
    store,
    transaction,
    clock,
    signOut,
    startSession,
    refresh,
    storedTokens,
    tokensOfFamily,
  };
}

describe("SignOut", () => {
  it("fails with VF_UNAUTHENTICATED without a cookie", async () => {
    const { transaction, signOut, startSession, storedTokens } = setup();
    await startSession();
    const usersBefore = transaction.usersSeen.length;

    await expect(signOut.execute({ refreshToken: null })).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });
    await expect(signOut.execute({ refreshToken: "" })).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    expect(transaction.usersSeen).toHaveLength(usersBefore);
    expect(storedTokens().every((token) => token.revokedAt === null)).toBe(true);
  });

  it("fails with VF_UNAUTHENTICATED for an unknown token and changes nothing", async () => {
    const { transaction, signOut, startSession, storedTokens } = setup();
    await startSession();
    const usersBefore = transaction.usersSeen.length;

    await expect(signOut.execute({ refreshToken: "never-issued" })).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    expect(transaction.usersSeen).toHaveLength(usersBefore);
    expect(storedTokens()).toHaveLength(1);
    expect(storedTokens().every((token) => token.revokedAt === null)).toBe(true);
  });

  it("fails with VF_UNAUTHENTICATED when the token row vanishes after the lookup", async () => {
    const { transaction, store, signOut } = setup({
      lookup: (store) => {
        const lookup = new InMemoryIdentityLookupRepository(store);
        lookup.answerRefreshTokenWith(USER_ID);
        return lookup;
      },
    });

    await expect(signOut.execute({ refreshToken: "deleted-meanwhile" })).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    expect(transaction.usersSeen.map((id) => id.value)).toEqual([USER_ID.value]);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("revokes every token in the family, not other families of the same user", async () => {
    const { clock, signOut, startSession, refresh, tokensOfFamily } = setup();
    const first = await startSession();
    const other = await startSession();
    const second = await refresh(first.refreshToken.value);
    clock.advanceSeconds(60);

    await signOut.execute({ refreshToken: second.session.refreshToken.value });

    const family = tokensOfFamily(first.familyId);
    expect(family).toHaveLength(2);
    for (const token of family) {
      expect(token.revokedAt?.toISOString()).toBe(clock.now().toISOString());
    }
    const untouched = tokensOfFamily(other.familyId);
    expect(untouched).toHaveLength(1);
    expect(untouched[0]?.revokedAt).toBeNull();
    const result = await refresh(other.refreshToken.value);
    expect(result.session.familyId).toBe(other.familyId);
  });

  it("signing out with an old rotated token still ends the whole family", async () => {
    const { clock, signOut, startSession, refresh, tokensOfFamily } = setup();
    const first = await startSession();
    await refresh(first.refreshToken.value);
    clock.advanceSeconds(60);

    await expect(
      signOut.execute({ refreshToken: first.refreshToken.value }),
    ).resolves.toBeUndefined();

    const family = tokensOfFamily(first.familyId);
    expect(family).toHaveLength(2);
    for (const token of family) {
      expect(token.revokedAt?.toISOString()).toBe(clock.now().toISOString());
    }
  });

  it("signing out twice succeeds and keeps the first revoke time", async () => {
    const { clock, signOut, startSession, tokensOfFamily } = setup();
    const first = await startSession();
    const firstSignOut = clock.now().toISOString();
    await signOut.execute({ refreshToken: first.refreshToken.value });
    clock.advanceSeconds(300);

    await expect(
      signOut.execute({ refreshToken: first.refreshToken.value }),
    ).resolves.toBeUndefined();

    expect(tokensOfFamily(first.familyId).map((t) => t.revokedAt?.toISOString())).toEqual([
      firstSignOut,
    ]);
  });

  it("signing out with an expired token still revokes its family", async () => {
    const { clock, signOut, startSession, tokensOfFamily } = setup();
    const first = await startSession();
    clock.advanceSeconds(15 * 86_400);

    await expect(
      signOut.execute({ refreshToken: first.refreshToken.value }),
    ).resolves.toBeUndefined();

    expect(tokensOfFamily(first.familyId).map((t) => t.revokedAt?.toISOString())).toEqual([
      clock.now().toISOString(),
    ]);
  });

  it("a refresh after sign-out fails", async () => {
    const { signOut, startSession, refresh } = setup();
    const first = await startSession();
    await signOut.execute({ refreshToken: first.refreshToken.value });

    await expect(refresh(first.refreshToken.value)).rejects.toMatchObject({
      code: "VF_REFRESH_REUSED",
    });
  });

  it("runs the work as the token's owner", async () => {
    const { transaction, signOut, startSession } = setup();
    const first = await startSession();
    const usersBefore = transaction.usersSeen.length;

    await signOut.execute({ refreshToken: first.refreshToken.value });

    expect(transaction.usersSeen.slice(usersBefore).map((id) => id.value)).toEqual([USER_ID.value]);
  });
});
