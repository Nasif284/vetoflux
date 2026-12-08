import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FakePasswordHasher } from "../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import { ACTION_TOKEN_LIFETIME_MINUTES } from "../../domain/entities/action-token.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import { IssueSession } from "./issue-session.use-case.ts";
import {
  SignUpWithPassword,
  type SignUpWithPasswordInput,
} from "./sign-up-with-password.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const ACCESS_TTL_SECONDS = 900;
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const VERIFY_EMAIL_PATH = "/verify-email";
const EXISTING_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

const VALID_INPUT: SignUpWithPasswordInput = {
  email: "ada@example.com",
  password: "correct horse battery",
  displayName: "Ada Lovelace",
  ip: "203.0.113.7",
  userAgent: "Mozilla/5.0",
};

function existingUser(email: string): User {
  return User.registerWithPassword({
    id: EXISTING_USER_ID,
    email: EmailAddress.create(email),
    displayName: DisplayName.create("Existing Person"),
    passwordHash: PasswordHash.create("$argon2id$fake$existing"),
    securityStamp: "existing-stamp",
    now: T0,
  });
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
  const lookup = options.lookup?.(store) ?? new InMemoryIdentityLookupRepository(store);
  const issueSession = new IssueSession({ tokens, accessTokens, ids, clock });
  const signUp = new SignUpWithPassword({
    lookup,
    transaction,
    passwords,
    tokens,
    ids,
    clock,
    issueSession,
    settings: { dashboardOrigin: DASHBOARD_ORIGIN, verifyEmailPath: VERIFY_EMAIL_PATH },
  });

  function run(overrides: Partial<SignUpWithPasswordInput> = {}) {
    return signUp.execute({ ...VALID_INPUT, ...overrides });
  }

  function expectNothingWritten(expectedUsers = 0): void {
    expect(store.users.size).toBe(expectedUsers);
    expect(store.actionTokens.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
    expect(store.emailOutbox).toHaveLength(0);
  }

  function onlyActionToken() {
    const [token, ...others] = [...store.actionTokens.values()];
    if (token === undefined || others.length > 0) {
      throw new Error("expected exactly one action token");
    }
    return token;
  }

  return {
    store,
    transaction,
    tokens,
    accessTokens,
    passwords,
    run,
    expectNothingWritten,
    onlyActionToken,
  };
}

describe("SignUpWithPassword", () => {
  it("fails with VF_CONFLICT for an email that exists in any letter case", async () => {
    const { store, passwords, run, expectNothingWritten } = setup();
    store.users.set(EXISTING_USER_ID.value, existingUser("Ada@Example.com"));

    await expect(run({ email: "ada@example.com" })).rejects.toMatchObject({
      code: "VF_CONFLICT",
    });

    expect(passwords.hashed).toHaveLength(0);
    expectNothingWritten(1);
  });

  it("fails with VF_CONFLICT when the insert hits the unique email index (signup race) and writes nothing", async () => {
    // The lookup answers "free" while the user is already stored, as if it was added in between.
    const { store, run, expectNothingWritten } = setup({
      lookup: (store) => {
        const lookup = new InMemoryIdentityLookupRepository(store);
        lookup.answerEmailWith(null);
        return lookup;
      },
    });
    store.users.set(EXISTING_USER_ID.value, existingUser("ada@example.com"));

    await expect(run()).rejects.toMatchObject({ code: "VF_CONFLICT" });

    expectNothingWritten(1);
  });

  it("signup signs an access token with emailVerified false", async () => {
    const { accessTokens, run } = setup();

    await run();

    expect(accessTokens.signed).toHaveLength(1);
    expect(accessTokens.signed[0]?.emailVerified).toBe(false);
  });

  it("rejects a short password before hashing it", async () => {
    const { passwords, run, expectNothingWritten } = setup();

    await expect(run({ password: "too short" })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });

    expect(passwords.hashed).toHaveLength(0);
    expectNothingWritten();
  });

  it("rejects an invalid email and an invalid display name before hashing", async () => {
    const { passwords, run, expectNothingWritten } = setup();

    await expect(run({ email: "not-an-email" })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });
    await expect(run({ displayName: "   " })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });

    expect(passwords.hashed).toHaveLength(0);
    expectNothingWritten();
  });

  it("writes nothing when the outbox insert fails", async () => {
    const { transaction, run, expectNothingWritten } = setup();
    const failure = new Error("outbox unavailable");
    transaction.repositories.emailOutbox.failWith(failure);

    await expect(run()).rejects.toBe(failure);

    expectNothingWritten();
  });

  it("writes no user or verification token when issuing the session fails", async () => {
    const { accessTokens, run, expectNothingWritten } = setup();
    const failure = new Error("signing key unavailable");
    accessTokens.failWith(failure);

    await expect(run()).rejects.toBe(failure);

    expectNothingWritten();
  });

  it("stores only the hash of the verification token, and the outbox payload carries the link", async () => {
    const { store, tokens, run, onlyActionToken } = setup();

    await run();

    const stored = onlyActionToken();
    const issued = tokens.issued[0];
    expect(issued).toBeDefined();
    expect(stored.tokenHash.toBytes()).toEqual(issued?.hash.toBytes());
    const storedFields = [
      stored.id,
      stored.userId.value,
      stored.purpose.value,
      stored.requestedIp,
      Array.from(stored.tokenHash.toBytes()).join(","),
    ].filter((field): field is string => typeof field === "string");
    for (const field of storedFields) {
      expect(field).not.toContain(issued?.value ?? "missing");
    }
    expect(store.emailOutbox).toHaveLength(1);
    expect(store.emailOutbox[0]?.toEmail.value).toBe("ada@example.com");
    expect(store.emailOutbox[0]?.verifyUrl).toBe(
      `${DASHBOARD_ORIGIN}${VERIFY_EMAIL_PATH}?token=${issued?.value ?? "missing"}`,
    );
  });

  it("creates an unverified user", async () => {
    const { store, passwords, run } = setup();

    const result = await run();

    expect(result.user.isEmailVerified).toBe(false);
    expect(result.user.emailVerifiedAt).toBeNull();
    expect(result.user.email.value).toBe("ada@example.com");
    expect(result.user.displayName.value).toBe("Ada Lovelace");
    expect(result.user.passwordHash?.value).toBe("$argon2id$fake$1");
    expect(passwords.hashed).toEqual([VALID_INPUT.password]);
    expect(store.users.get(result.user.id.value)).toBe(result.user);
  });

  it("runs the writes as the new user", async () => {
    const { transaction, run } = setup();

    const result = await run();

    expect(transaction.usersSeen).toHaveLength(1);
    expect(transaction.usersSeen[0]?.equals(result.user.id)).toBe(true);
  });

  it("signs the user in: the session's refresh token row and access token belong to the new user", async () => {
    const { store, accessTokens, run } = setup();

    const result = await run();

    const [refreshToken, ...others] = [...store.refreshTokens.values()];
    expect(others).toHaveLength(0);
    expect(refreshToken?.userId.equals(result.user.id)).toBe(true);
    expect(refreshToken?.familyId).toBe(result.session.familyId);
    expect(result.session.accessToken.token).toBe("access-token-1");
    expect(accessTokens.signed).toHaveLength(1);
    expect(accessTokens.signed[0]?.userId.equals(result.user.id)).toBe(true);
    expect(accessTokens.signed[0]?.sessionFamilyId).toBe(result.session.familyId);
  });

  it("the verification token is for email_verify and expires in 24 hours", async () => {
    const { run, onlyActionToken } = setup();

    const result = await run();

    const stored = onlyActionToken();
    expect(stored.purpose.value).toBe("email_verify");
    expect(stored.userId.equals(result.user.id)).toBe(true);
    expect(stored.expiresAt).toEqual(
      new Date(T0.getTime() + ACTION_TOKEN_LIFETIME_MINUTES.email_verify * 60_000),
    );
    expect(ACTION_TOKEN_LIFETIME_MINUTES.email_verify).toBe(1440);
  });
});
