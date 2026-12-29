import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { FakePasswordHasher } from "../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FakeRateLimiter } from "../../../../../test/fakes/identity/services/fake-rate-limiter.ts";
import { recordCalls } from "../../../../../test/fakes/shared/services/call-recorder.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { ActionToken } from "../../domain/entities/action-token.entity.ts";
import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { RateLimitScopes } from "../../domain/enums/rate-limit-scope.enum.ts";
import { LockoutPolicy } from "../../domain/services/lockout-policy.ts";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type {
  IIdentityRepositories,
  IIdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { IPasswordHasher } from "../ports/services/password-hasher.port.ts";
import { ResetPasswordUseCase } from "./reset-password.use-case.ts";

const T0 = new Date("2026-12-22T10:00:00Z");
const IP = "198.51.100.9";
const NEW_PASSWORD = "correct horse battery staple";
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const PER_IP = { limit: 20, windowSeconds: 3600 };
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");
const FAMILY_EXPIRES_AT = new Date("2027-01-22T10:00:00Z");

function minutesAfter(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const passwords = new FakePasswordHasher();
  const rateLimiter = new FakeRateLimiter();
  const log: string[] = [];
  const hashedInsideTransaction: boolean[] = [];

  const loggedTransaction: IIdentityTransaction = {
    asUser: (userId, work) => {
      log.push("transaction.asUser");
      return transaction.asUser(userId, (repositories: IIdentityRepositories) =>
        work({
          ...repositories,
          users: recordCalls(repositories.users, "users", log),
          actionTokens: recordCalls(repositories.actionTokens, "actionTokens", log),
          refreshTokens: recordCalls(repositories.refreshTokens, "refreshTokens", log),
        }),
      );
    },
    asSignup: () => Promise.reject(new Error("ResetPassword must not open a sign-up transaction")),
    asSignupToken: () =>
      Promise.reject(new Error("ResetPassword must not open a sign-up token transaction")),
    asNewUser: () =>
      Promise.reject(new Error("ResetPassword must not open a new-user transaction")),
    asNewInvitedUser: () =>
      Promise.reject(new Error("ResetPassword must not open an invited-user transaction")),
  };
  const watchedPasswords: IPasswordHasher = {
    hash: (password) => {
      log.push("passwords.hash");
      hashedInsideTransaction.push(transaction.isOpen);
      return passwords.hash(password);
    },
    verify: (hash, password) => passwords.verify(hash, password),
    verifyDummy: () => passwords.verifyDummy(),
  };

  const useCase = new ResetPasswordUseCase({
    lookup: transaction.lookups,
    transaction: loggedTransaction,
    tokens,
    passwords: watchedPasswords,
    rateLimiter,
    ids,
    clock,
    settings: { perIp: PER_IP },
  });

  function seedUser(id: UserId = USER_ID, email = "ada@example.com"): User {
    const user = User.registerWithPassword({
      id,
      email: EmailAddress.create(email),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: PasswordHash.create("$argon2id$fake$old"),
      securityStamp: "stamp-old",
      now: T0,
    });
    store.users.set(id.value, user);
    return user;
  }

  function seedLink(options: { usedAt?: Date; issuedAt?: Date; userId?: UserId } = {}): string {
    const opaque = tokens.create();
    const token = ActionToken.issue({
      id: `token-${String(tokens.issued.length)}`,
      userId: options.userId ?? USER_ID,
      purpose: PASSWORD_RESET,
      tokenHash: opaque.hash,
      requestedIp: IP,
      now: options.issuedAt ?? minutesAfter(T0, -5),
    });
    if (options.usedAt !== undefined) {
      token.consume(PASSWORD_RESET, options.usedAt);
    }
    store.actionTokens.set(token.id, token);
    return opaque.value;
  }

  function seedSession(id: string, familyId: string, userId: UserId = USER_ID): void {
    const token = RefreshToken.issue({
      id,
      userId,
      tokenHash: TokenHash.create(new Uint8Array(32).fill(200 + store.refreshTokens.size)),
      familyId,
      familyExpiresAt: FAMILY_EXPIRES_AT,
      ip: IP,
      userAgent: "Firefox/130",
      now: minutesAfter(T0, -60),
    });
    store.refreshTokens.set(id, token);
  }

  function reset(token: string, password: string = NEW_PASSWORD, ip: string | null = IP) {
    return useCase.execute({ token, password, ip });
  }

  return {
    store,
    transaction,
    clock,
    passwords,
    rateLimiter,
    log,
    hashedInsideTransaction,
    seedUser,
    seedLink,
    seedSession,
    reset,
  };
}

async function failureOf(run: () => Promise<unknown>): Promise<DomainError> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected the call to fail");
}

describe("ResetPasswordUseCase", () => {
  it("fails with VF_TOKEN_INVALID for an unknown, used, expired or superseded token and never runs Argon2", async () => {
    const { seedUser, seedLink, reset, passwords, store, transaction } = setup();
    seedUser();
    const superseded = seedLink();
    await transaction.repositories.actionTokens.markOpenTokensUsed(
      USER_ID,
      PASSWORD_RESET,
      minutesAfter(T0, -2),
    );
    const used = seedLink({ usedAt: minutesAfter(T0, -1) });
    const expired = seedLink({ issuedAt: minutesAfter(T0, -30) });
    const messages = new Set<string>();

    for (const token of ["never-issued", "", "x".repeat(44), used, expired, superseded]) {
      const error = await failureOf(() => reset(token));
      expect(error.code).toBe("VF_TOKEN_INVALID");
      messages.add(error.message);
    }

    expect(messages.size).toBe(1);
    expect(passwords.hashed).toEqual([]);
    expect(store.users.get(USER_ID.value)?.securityStamp).toBe("stamp-old");
  });

  it("rejects a short or over-long password before any lookup or count", async () => {
    const { seedUser, seedLink, reset, rateLimiter, log } = setup();
    seedUser();
    const token = seedLink();

    for (const password of ["short", "p".repeat(129)]) {
      const error = await failureOf(() => reset(token, password));
      expect(error.code).toBe("VF_VALIDATION_FAILED");
      expect(error.details).toEqual([{ field: "password", rule: "length" }]);
    }

    expect(rateLimiter.hits).toEqual([]);
    expect(log).toEqual([]);
  });

  it("fails with VF_RATE_LIMITED on the 21st attempt from one IP", async () => {
    const { seedUser, reset, rateLimiter, log } = setup();
    seedUser();
    rateLimiter.retryAfterSeconds = 1200;
    for (let n = 0; n < 20; n += 1) {
      await failureOf(() => reset(`junk-${String(n)}`));
    }
    const logBefore = log.length;

    const error = await failureOf(() => reset("junk-21"));

    expect(error.code).toBe("VF_RATE_LIMITED");
    expect(error.retryAfterSeconds).toBe(1200);
    expect(rateLimiter.countOf(RateLimitScopes.PASSWORD_RESET_BY_IP, IP)).toBe(21);
    expect(rateLimiter.hits.at(-1)).toEqual({
      scope: RateLimitScopes.PASSWORD_RESET_BY_IP,
      subject: IP,
      ...PER_IP,
    });
    expect(log).toHaveLength(logBefore);
  });

  it("hashes the password outside any transaction", async () => {
    const { seedUser, seedLink, reset, hashedInsideTransaction } = setup();
    seedUser();

    await reset(seedLink());

    expect(hashedInsideTransaction).toEqual([false]);
  });

  it("locks the user row before the token row", async () => {
    const { seedUser, seedLink, reset, log } = setup();
    seedUser();

    await reset(seedLink());

    const writeTransaction = log.slice(log.lastIndexOf("transaction.asUser"));
    expect(writeTransaction.slice(0, 3)).toEqual([
      "transaction.asUser",
      "users.findByIdForUpdate",
      "actionTokens.findByHashForUpdate",
    ]);
    expect(log.indexOf("passwords.hash")).toBeLessThan(log.lastIndexOf("transaction.asUser"));
  });

  it("a second use of the same link fails", async () => {
    const { seedUser, seedLink, reset, store } = setup();
    seedUser();
    const token = seedLink();

    await reset(token);
    const afterFirst = store.users.get(USER_ID.value)?.passwordHash?.value;
    const error = await failureOf(() => reset(token, "another password entirely"));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(store.users.get(USER_ID.value)?.passwordHash?.value).toBe(afterFirst);
  });

  it("revokes every refresh token of the user, in every family", async () => {
    const { seedUser, seedLink, seedSession, reset, store } = setup();
    seedUser();
    seedUser(OTHER_USER_ID, "other@example.com");
    seedSession("rt-1", "family-a");
    seedSession("rt-2", "family-a");
    seedSession("rt-3", "family-b");
    seedSession("rt-other", "family-c", OTHER_USER_ID);

    await reset(seedLink());

    for (const id of ["rt-1", "rt-2", "rt-3"]) {
      expect(store.refreshTokens.get(id)?.revokedAt).toEqual(T0);
    }
    expect(store.refreshTokens.get("rt-other")?.revokedAt).toBeNull();
  });

  it("rotates the security stamp, clears the lockout and leaves lastLoginAt unchanged", async () => {
    const { seedUser, seedLink, reset, store, passwords } = setup();
    const user = seedUser();
    user.recordSuccessfulLogin(minutesAfter(T0, -90));
    const policy = new LockoutPolicy();
    for (let n = 0; n < 5; n += 1) {
      user.recordFailedLogin(minutesAfter(T0, -1), policy);
    }
    expect(user.isLocked(T0)).toBe(true);

    await reset(seedLink());

    const saved = store.users.get(USER_ID.value);
    expect(saved?.securityStamp).not.toBe("stamp-old");
    expect(saved?.securityStamp).not.toBe("");
    expect(saved?.failedLoginCount).toBe(0);
    expect(saved?.isLocked(T0)).toBe(false);
    expect(saved?.lastLoginAt).toEqual(minutesAfter(T0, -90));
    expect(passwords.hashed).toEqual([NEW_PASSWORD]);
    expect(saved?.passwordHash?.value).not.toBe("$argon2id$fake$old");
    expect(saved?.version).toBe(user.version + 1);
  });

  it("marks other open reset tokens used", async () => {
    const { seedUser, seedLink, reset, store } = setup();
    seedUser();
    const first = seedLink();
    seedLink();

    await reset(first);

    for (const token of store.actionTokens.values()) {
      expect(token.usedAt).toEqual(T0);
    }
  });

  it("writes nothing when revoking the refresh tokens fails", async () => {
    const { seedUser, seedLink, seedSession, reset, store, transaction } = setup();
    seedUser();
    seedSession("rt-1", "family-a");
    const token = seedLink();
    transaction.repositories.refreshTokens.failRevokeAllWith(new Error("database went away"));

    await expect(reset(token)).rejects.toThrow("database went away");

    const user = store.users.get(USER_ID.value);
    expect(user?.passwordHash?.value).toBe("$argon2id$fake$old");
    expect(user?.securityStamp).toBe("stamp-old");
    expect([...store.actionTokens.values()].every((stored) => stored.usedAt === null)).toBe(true);
    expect(store.refreshTokens.get("rt-1")?.revokedAt).toBeNull();
  });
});
