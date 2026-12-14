import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakePasswordHasher } from "../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { SignupRequest } from "../../domain/entities/signup-request.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CompleteSignUpUseCase } from "./complete-sign-up.use-case.ts";
import type { CompleteSignUpInput } from "../ports/use-cases/complete-sign-up.use-case.port.ts";
import { IssueSessionUseCase } from "./issue-session.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const ACCESS_TTL_SECONDS = 900;
const SIGNUP_EMAIL = "new.user@example.com";
const REQUEST_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const EXISTING_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: ACCESS_TTL_SECONDS });
  const ids = new SequentialIdGenerator();
  const passwords = new FakePasswordHasher();
  // The same lookups the transaction hands out, so a test can stage an answer.
  const lookup = transaction.lookups;
  const issueSession = new IssueSessionUseCase({ tokens, accessTokens, ids, clock });
  const completeSignUp = new CompleteSignUpUseCase({
    transaction,
    passwords,
    tokens,
    ids,
    clock,
    issueSession,
  });

  // The link a user got by email: the plain value goes in the URL, only its hash is stored.
  const link = tokens.create();
  function seedRequest(): void {
    store.signupRequests.set(
      REQUEST_ID,
      SignupRequest.issue({
        id: REQUEST_ID,
        email: EmailAddress.create(SIGNUP_EMAIL),
        tokenHash: link.hash,
        requestedIp: null,
        now: T0,
      }),
    );
  }
  seedRequest();

  function run(overrides: Partial<CompleteSignUpInput> = {}) {
    return completeSignUp.execute({
      token: link.value,
      password: "correct horse battery",
      displayName: "Ada Lovelace",
      ip: "203.0.113.7",
      userAgent: "Mozilla/5.0",
      ...overrides,
    });
  }

  function addUserWithEmail(email: string): void {
    const user = User.registerWithPassword({
      id: EXISTING_USER_ID,
      email: EmailAddress.create(email),
      displayName: DisplayName.create("Existing Person"),
      passwordHash: PasswordHash.create("$argon2id$fake$existing"),
      securityStamp: "existing-stamp",
      now: T0,
    });
    store.users.set(user.id.value, user);
  }

  function storedRequest(): SignupRequest {
    const request = store.signupRequests.get(REQUEST_ID);
    if (request === undefined) {
      throw new Error("the sign-up request is missing");
    }
    return request;
  }

  return {
    store,
    transaction,
    clock,
    tokens,
    accessTokens,
    passwords,
    lookup,
    link,
    run,
    addUserWithEmail,
    storedRequest,
  };
}

describe("CompleteSignUp", () => {
  it("fails with VF_TOKEN_INVALID for an unknown, used or expired token, and never runs Argon2", async () => {
    const { store, clock, passwords, run, storedRequest } = setup();

    await expect(run({ token: "never-issued" })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    clock.advanceSeconds(3600); // exactly at expiry
    await expect(run()).rejects.toMatchObject({ code: "VF_TOKEN_INVALID" });
    clock.advanceSeconds(60); // after expiry
    await expect(run()).rejects.toMatchObject({ code: "VF_TOKEN_INVALID" });

    // Used: a fresh clock is not possible, so mark the stored request used directly.
    const used = SignupRequest.restore({
      id: storedRequest().id,
      email: storedRequest().email,
      tokenHash: storedRequest().tokenHash,
      expiresAt: new Date(T0.getTime() + 10 * 3600_000),
      usedAt: T0,
      requestedIp: null,
      createdAt: T0,
    });
    store.signupRequests.set(used.id, used);
    await expect(run()).rejects.toMatchObject({ code: "VF_TOKEN_INVALID" });

    expect(passwords.hashed).toHaveLength(0);
    expect(store.users.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("rejects a short password and an empty display name before checking the token", async () => {
    const { store, transaction, passwords, run, storedRequest } = setup();

    await expect(run({ password: "too short" })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });
    await expect(run({ displayName: "   " })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });

    expect(transaction.signupTokenHashesSeen).toHaveLength(0);
    expect(transaction.usersSeen).toHaveLength(0);
    expect(passwords.hashed).toHaveLength(0);
    expect(storedRequest().usedAt).toBeNull();
    expect(store.users.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("fails with VF_CONFLICT when the email got an account after the link was sent, and leaves the token unused", async () => {
    const { store, addUserWithEmail, run, storedRequest } = setup();
    addUserWithEmail("New.User@Example.com");

    await expect(run()).rejects.toMatchObject({ code: "VF_CONFLICT" });

    expect(storedRequest().usedAt).toBeNull();
    expect(store.users.size).toBe(1);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("a usable link for an email that already has an account fails with VF_CONFLICT without hashing the password", async () => {
    const { store, passwords, addUserWithEmail, run, storedRequest } = setup();
    addUserWithEmail(SIGNUP_EMAIL);

    await expect(run()).rejects.toMatchObject({ code: "VF_CONFLICT" });

    expect(passwords.hashed).toHaveLength(0);
    expect(storedRequest().usedAt).toBeNull();
    expect(store.users.size).toBe(1);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("fails with VF_CONFLICT when the insert hits the unique email index (race) and leaves the link unused", async () => {
    const { store, lookup, addUserWithEmail, run, storedRequest } = setup();
    addUserWithEmail(SIGNUP_EMAIL);
    // The lookup answers "free" while the user is already stored, as if added in between.
    lookup.answerEmailWith(null);

    await expect(run()).rejects.toMatchObject({ code: "VF_CONFLICT" });

    expect(storedRequest().usedAt).toBeNull();
    expect(store.users.size).toBe(1);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("hashes the password outside any transaction", async () => {
    const { transaction, passwords, run } = setup();
    const openDuringHash: boolean[] = [];
    const hash = passwords.hash.bind(passwords);
    passwords.hash = (password) => {
      openDuringHash.push(transaction.isOpen);
      return hash(password);
    };

    await run();

    expect(openDuringHash).toEqual([false]);
  });

  it("creates a verified user, uses up the token and starts a session in one transaction", async () => {
    const { store, transaction, passwords, run, storedRequest } = setup();

    const { user, session } = await run();

    expect(user.emailVerifiedAt).toEqual(T0);
    expect(user.email.value).toBe(SIGNUP_EMAIL);
    expect(user.displayName.value).toBe("Ada Lovelace");
    expect(user.passwordHash?.value).toBe("$argon2id$fake$1");
    expect(passwords.hashed).toEqual(["correct horse battery"]);
    expect(store.users.size).toBe(1);
    expect(storedRequest().usedAt?.toISOString()).toBe(T0.toISOString());
    const rows = [...store.refreshTokens.values()];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId.equals(user.id)).toBe(true);
    expect(session.refreshToken.value).not.toBe("");
    expect(session.accessToken.token).not.toBe("");
    expect(transaction.usersSeen).toHaveLength(1);
    expect(transaction.usersSeen[0]?.equals(user.id)).toBe(true);
  });

  it("writes no user and leaves the link unused when issuing the session fails", async () => {
    const { store, accessTokens, run, storedRequest } = setup();
    const failure = new Error("signing key unavailable");
    accessTokens.failWith(failure);

    await expect(run()).rejects.toBe(failure);

    expect(store.users.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
    expect(storedRequest().usedAt).toBeNull();
  });

  it("a second use of the same link fails", async () => {
    const { store, run } = setup();

    await run();
    await expect(run({ displayName: "Someone Else" })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(store.users.size).toBe(1);
    expect(store.refreshTokens.size).toBe(1);
  });
});
