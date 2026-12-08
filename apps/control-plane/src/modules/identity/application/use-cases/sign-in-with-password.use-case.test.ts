import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FakePasswordHasher } from "../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { LockoutPolicy } from "../../domain/services/lockout-policy.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import { IssueSession } from "./issue-session.use-case.ts";
import {
  SignInWithPassword,
  type SignInWithPasswordInput,
} from "./sign-in-with-password.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const ACCESS_TTL_SECONDS = 900;
const LOCK_MINUTES = 15;
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55");
const CORRECT_PASSWORD = "correct horse battery";
const WRONG_PASSWORD = "wrong horse battery!!";

const VALID_INPUT: SignInWithPasswordInput = {
  email: "ada@example.com",
  password: CORRECT_PASSWORD,
  ip: "203.0.113.7",
  userAgent: "Mozilla/5.0",
};

function minutesAfter(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

async function rejection(promise: Promise<unknown>): Promise<DomainError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected the call to reject");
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
  const passwords = new FakePasswordHasher();
  const lockout = new LockoutPolicy();
  const lookup = options.lookup?.(store) ?? new InMemoryIdentityLookupRepository(store);
  const issueSession = new IssueSession({ tokens, accessTokens, ids, clock });
  const signIn = new SignInWithPassword({
    lookup,
    transaction,
    passwords,
    clock,
    lockout,
    issueSession,
  });

  function addPasswordUser(email = "ada@example.com", failures = 0): User {
    const user = User.registerWithPassword({
      id: USER_ID,
      email: EmailAddress.create(email),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: passwords.seed(CORRECT_PASSWORD),
      securityStamp: "stamp-1",
      now: T0,
    });
    for (let i = 0; i < failures; i += 1) {
      user.recordFailedLogin(T0, lockout);
    }
    store.users.set(USER_ID.value, user);
    return user;
  }

  function addGoogleUser(): User {
    const user = User.registerFromGoogle({
      id: USER_ID,
      email: EmailAddress.create("ada@example.com"),
      displayName: DisplayName.create("Ada Lovelace"),
      securityStamp: "stamp-1",
      now: T0,
    });
    store.users.set(USER_ID.value, user);
    return user;
  }

  function storedUser(): User {
    const user = store.users.get(USER_ID.value);
    if (user === undefined) {
      throw new Error("expected the user to be stored");
    }
    return user;
  }

  function run(overrides: Partial<SignInWithPasswordInput> = {}) {
    return signIn.execute({ ...VALID_INPUT, ...overrides });
  }

  function expectNoSession(): void {
    expect(store.refreshTokens.size).toBe(0);
    expect(accessTokens.signed).toHaveLength(0);
  }

  return {
    store,
    transaction,
    clock,
    accessTokens,
    passwords,
    addPasswordUser,
    addGoogleUser,
    storedUser,
    run,
    expectNoSession,
  };
}

describe("SignInWithPassword", () => {
  it("returns the signed-in user", async () => {
    const { addPasswordUser, run } = setup();
    addPasswordUser().markEmailVerified(T0);

    const result = await run();

    expect(result.user.email.value).toBe("ada@example.com");
    expect(result.user.displayName.value).toBe("Ada Lovelace");
    expect(result.user.isEmailVerified).toBe(true);
    expect(result.user.id.equals(result.userId)).toBe(true);
  });

  it("sign-in signs emailVerified from the user (false for an unverified user, true for a verified one)", async () => {
    const unverified = setup();
    unverified.addPasswordUser();
    await unverified.run();
    expect(unverified.accessTokens.signed).toHaveLength(1);
    expect(unverified.accessTokens.signed[0]?.emailVerified).toBe(false);

    const verified = setup();
    verified.addPasswordUser().markEmailVerified(T0);
    await verified.run();
    expect(verified.accessTokens.signed).toHaveLength(1);
    expect(verified.accessTokens.signed[0]?.emailVerified).toBe(true);
  });

  it("fails with VF_INVALID_CREDENTIALS for an unknown email and still runs a dummy verify", async () => {
    const { passwords, transaction, run, expectNoSession } = setup();

    await expect(run({ email: "nobody@example.com" })).rejects.toMatchObject({
      code: "VF_INVALID_CREDENTIALS",
    });

    expect(passwords.dummyVerifies).toBe(1);
    expect(passwords.verified).toHaveLength(0);
    expect(transaction.usersSeen).toHaveLength(0);
    expectNoSession();
  });

  it("fails with VF_INVALID_CREDENTIALS and a dummy verify when the user vanishes after the lookup", async () => {
    const { passwords, run, expectNoSession } = setup({
      lookup: (store) => {
        const lookup = new InMemoryIdentityLookupRepository(store);
        lookup.answerEmailWith(USER_ID);
        return lookup;
      },
    });

    await expect(run()).rejects.toMatchObject({ code: "VF_INVALID_CREDENTIALS" });

    expect(passwords.dummyVerifies).toBe(1);
    expect(passwords.verified).toHaveLength(0);
    expectNoSession();
  });

  it("fails the same way for a Google-only user and runs a dummy verify", async () => {
    const { passwords, addGoogleUser, storedUser, run, expectNoSession } = setup();
    addGoogleUser();

    await expect(run()).rejects.toMatchObject({ code: "VF_INVALID_CREDENTIALS" });

    expect(passwords.dummyVerifies).toBe(1);
    expect(passwords.verified).toHaveLength(0);
    expect(storedUser().passwordHash).toBeNull();
    expect(storedUser().failedLoginCount).toBe(0);
    expectNoSession();
  });

  it("answers the same VF_INVALID_CREDENTIALS for an unknown email, a Google-only user and a wrong password", async () => {
    const unknown = setup();
    const google = setup();
    google.addGoogleUser();
    const wrong = setup();
    wrong.addPasswordUser();

    const unknownError = await rejection(unknown.run({ email: "nobody@example.com" }));
    const googleError = await rejection(google.run());
    const wrongError = await rejection(wrong.run({ password: WRONG_PASSWORD }));

    expect(unknownError.code).toBe("VF_INVALID_CREDENTIALS");
    expect(googleError.code).toBe(unknownError.code);
    expect(wrongError.code).toBe(unknownError.code);
    expect(googleError.message).toBe(unknownError.message);
    expect(wrongError.message).toBe(unknownError.message);
  });

  it("fails with VF_ACCOUNT_LOCKED for a locked user, right or wrong password, without checking the real password or counting the attempt", async () => {
    const { passwords, addPasswordUser, storedUser, run, expectNoSession } = setup();
    addPasswordUser("ada@example.com", 5);
    const lockedUntil = storedUser().lockedUntil;
    expect(lockedUntil?.toISOString()).toBe(minutesAfter(T0, LOCK_MINUTES).toISOString());

    await expect(run({ password: CORRECT_PASSWORD })).rejects.toMatchObject({
      code: "VF_ACCOUNT_LOCKED",
    });
    await expect(run({ password: WRONG_PASSWORD })).rejects.toMatchObject({
      code: "VF_ACCOUNT_LOCKED",
    });

    expect(passwords.dummyVerifies).toBe(2);
    expect(passwords.verified).toHaveLength(0);
    expect(storedUser().failedLoginCount).toBe(5);
    expect(storedUser().lockedUntil?.toISOString()).toBe(lockedUntil?.toISOString());
    expectNoSession();
  });

  it("counts a failed attempt and locks on the 5th", async () => {
    const { clock, addPasswordUser, storedUser, run } = setup();
    addPasswordUser();

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(run({ password: WRONG_PASSWORD })).rejects.toMatchObject({
        code: "VF_INVALID_CREDENTIALS",
      });
      expect(storedUser().failedLoginCount).toBe(attempt);
      expect(storedUser().lockedUntil).toBeNull();
    }

    // The 5th call still answers "invalid credentials"; the lock shows from the next call on.
    await expect(run({ password: WRONG_PASSWORD })).rejects.toMatchObject({
      code: "VF_INVALID_CREDENTIALS",
    });
    expect(storedUser().failedLoginCount).toBe(5);
    expect(storedUser().lockedUntil?.toISOString()).toBe(
      minutesAfter(clock.now(), LOCK_MINUTES).toISOString(),
    );
  });

  it("keeps the failure count when the save is committed and the call still fails", async () => {
    const { passwords, addPasswordUser, storedUser, run } = setup();
    addPasswordUser();

    await expect(run({ password: WRONG_PASSWORD })).rejects.toMatchObject({
      code: "VF_INVALID_CREDENTIALS",
    });

    // The error is thrown after the transaction commits; a rollback would lose this count.
    expect(storedUser().failedLoginCount).toBe(1);
    expect(storedUser().version).toBe(2);
    expect(passwords.verified).toHaveLength(1);
    expect(passwords.dummyVerifies).toBe(0);
  });

  it("the 6th attempt is refused as locked even with the right password", async () => {
    const { passwords, addPasswordUser, storedUser, run, expectNoSession } = setup();
    addPasswordUser();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(run({ password: WRONG_PASSWORD })).rejects.toMatchObject({
        code: "VF_INVALID_CREDENTIALS",
      });
    }

    await expect(run({ password: CORRECT_PASSWORD })).rejects.toMatchObject({
      code: "VF_ACCOUNT_LOCKED",
    });

    expect(passwords.verified).toHaveLength(5);
    expect(storedUser().failedLoginCount).toBe(5);
    expectNoSession();
  });

  it("issues no session on any failure", async () => {
    const { addPasswordUser, run, expectNoSession } = setup();
    addPasswordUser();

    await expect(run({ email: "nobody@example.com" })).rejects.toBeInstanceOf(DomainError);
    await expect(run({ password: "short" })).rejects.toBeInstanceOf(DomainError);
    await expect(run({ email: "not-an-email" })).rejects.toBeInstanceOf(DomainError);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(run({ password: WRONG_PASSWORD })).rejects.toBeInstanceOf(DomainError);
    }
    await expect(run()).rejects.toMatchObject({ code: "VF_ACCOUNT_LOCKED" });

    expectNoSession();
  });

  it("rejects an over-long password before any verify", async () => {
    const { passwords, addPasswordUser, run, expectNoSession } = setup();
    addPasswordUser();

    await expect(run({ password: "x".repeat(129) })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });

    expect(passwords.verified).toHaveLength(0);
    expect(passwords.dummyVerifies).toBe(0);
    expectNoSession();
  });

  it("matches the email in any letter case", async () => {
    const { addPasswordUser, run } = setup();
    addPasswordUser("Ada@Example.com");

    const result = await run({ email: "ADA@example.COM" });

    expect(result.userId.equals(USER_ID)).toBe(true);
  });

  it("runs the work as the user found by the lookup", async () => {
    const { transaction, addPasswordUser, run } = setup();
    addPasswordUser();

    await run();

    expect(transaction.usersSeen).toHaveLength(1);
    expect(transaction.usersSeen[0]?.equals(USER_ID)).toBe(true);
  });

  it("signs the user in: the session belongs to the user and lastLoginAt is now", async () => {
    const { store, accessTokens, addPasswordUser, storedUser, run } = setup();
    addPasswordUser("ada@example.com", 3);

    const result = await run();

    expect(result.userId.equals(USER_ID)).toBe(true);
    const [refreshToken, ...others] = [...store.refreshTokens.values()];
    expect(others).toHaveLength(0);
    expect(refreshToken?.userId.equals(USER_ID)).toBe(true);
    expect(refreshToken?.familyId).toBe(result.session.familyId);
    expect(result.session.accessToken.token).toBe("access-token-1");
    expect(accessTokens.signed).toHaveLength(1);
    expect(accessTokens.signed[0]?.userId.equals(USER_ID)).toBe(true);
    expect(storedUser().lastLoginAt?.toISOString()).toBe(T0.toISOString());
    expect(storedUser().failedLoginCount).toBe(0);
    expect(storedUser().lockedUntil).toBeNull();
  });

  it("rehashes the password when needsRehash is true", async () => {
    const { passwords, addPasswordUser, storedUser, run } = setup();
    addPasswordUser();
    const oldHash = storedUser().passwordHash?.value;
    passwords.requireRehash();

    await run();

    expect(passwords.hashed).toEqual([CORRECT_PASSWORD]);
    expect(storedUser().passwordHash?.value).toBe("$argon2id$fake$1");
    expect(storedUser().passwordHash?.value).not.toBe(oldHash);
    expect(storedUser().securityStamp).toBe("stamp-1");
  });

  it("does not rehash when needsRehash is false", async () => {
    const { passwords, addPasswordUser, storedUser, run } = setup();
    addPasswordUser();
    const oldHash = storedUser().passwordHash?.value;

    await run();

    expect(passwords.hashed).toHaveLength(0);
    expect(storedUser().passwordHash?.value).toBe(oldHash);
  });

  it("starts a new token family on success", async () => {
    const { store, addPasswordUser, run } = setup();
    addPasswordUser();

    const first = await run();
    const second = await run();

    expect(first.session.familyId).not.toBe(second.session.familyId);
    expect(store.refreshTokens.size).toBe(2);
  });

  it("lets the right password in once the lock has expired, and resets the count", async () => {
    const { clock, addPasswordUser, storedUser, run } = setup();
    addPasswordUser("ada@example.com", 5);
    await expect(run()).rejects.toMatchObject({ code: "VF_ACCOUNT_LOCKED" });
    clock.advanceSeconds(LOCK_MINUTES * 60);

    const result = await run();

    expect(result.userId.equals(USER_ID)).toBe(true);
    expect(storedUser().failedLoginCount).toBe(0);
    expect(storedUser().lockedUntil).toBeNull();
    expect(storedUser().lastLoginAt?.toISOString()).toBe(
      minutesAfter(T0, LOCK_MINUTES).toISOString(),
    );
  });
});
