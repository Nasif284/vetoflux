import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeGoogleIdentity } from "../../../../../test/fakes/identity/services/fake-google-identity.ts";
import { FakeOAuthStateSealer } from "../../../../../test/fakes/identity/services/fake-oauth-state-sealer.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FakeSecretComparer } from "../../../../../test/fakes/identity/services/fake-secret-comparer.ts";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import { ExternalLogin } from "../../domain/entities/external-login.entity.ts";
import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { LockoutPolicy } from "../../domain/services/lockout-policy.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { TokenHash } from "../../domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { GoogleProfile } from "../ports/services/google-identity.port.ts";
import {
  CompleteGoogleSignIn,
  type CompleteGoogleSignInInput,
} from "./complete-google-sign-in.use-case.ts";
import { IssueSession } from "./issue-session.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const ACCESS_TTL_SECONDS = 900;
const STATE_LIFETIME_SECONDS = 600;
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f66");
const SUBJECT = "google-subject-1";
const EMAIL = "ada@example.com";
const PASSWORD_HASH = "$argon2id$fake$ada";

const SEALED_STATE = {
  state: "state-1",
  nonce: "nonce-1",
  codeVerifier: "verifier-1",
  returnTo: "/w/abc",
  expiresAt: new Date(T0.getTime() + STATE_LIFETIME_SECONDS * 1000),
};

function profile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
  return {
    subject: SUBJECT,
    email: EMAIL,
    emailVerified: true,
    name: "Ada Lovelace",
    ...overrides,
  };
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

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: ACCESS_TTL_SECONDS });
  const ids = new SequentialIdGenerator();
  const sealer = new FakeOAuthStateSealer();
  const comparer = new FakeSecretComparer();
  const google = new FakeGoogleIdentity();
  const lookup = new InMemoryIdentityLookupRepository(store);
  const lockout = new LockoutPolicy();
  const issueSession = new IssueSession({ tokens, accessTokens, ids, clock });
  const completeSignIn = new CompleteGoogleSignIn({
    sealer,
    comparer,
    google,
    lookup,
    transaction,
    ids,
    clock,
    issueSession,
  });

  const sealedState = sealer.seal(SEALED_STATE);

  function validInput(
    overrides: Partial<CompleteGoogleSignInInput> = {},
  ): CompleteGoogleSignInInput {
    return {
      code: "code-1",
      state: SEALED_STATE.state,
      sealedState,
      ip: "203.0.113.7",
      userAgent: "Mozilla/5.0",
      ...overrides,
    };
  }

  function run(overrides: Partial<CompleteGoogleSignInInput> = {}) {
    return completeSignIn.execute(validInput(overrides));
  }

  function googleSays(overrides: Partial<GoogleProfile> = {}): void {
    google.answerWith({ outcome: "verified", profile: profile(overrides) });
  }

  /** Seeds a password user, verified or not. */
  function seedUser(options: { verified: boolean; failures?: number }): User {
    const user = User.registerWithPassword({
      id: USER_ID,
      email: EmailAddress.create(EMAIL),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: PasswordHash.create(PASSWORD_HASH),
      securityStamp: "stamp-1",
      now: T0,
    });
    if (options.verified) {
      user.markEmailVerified(T0);
    }
    for (let i = 0; i < (options.failures ?? 0); i += 1) {
      user.recordFailedLogin(T0, lockout);
    }
    store.users.set(USER_ID.value, user);
    return user;
  }

  function seedLink(): void {
    const login = ExternalLogin.create({
      id: "link-1",
      userId: USER_ID,
      provider: "google",
      providerUserId: SUBJECT,
      now: T0,
    });
    store.externalLogins.set(login.id, login);
  }

  /** An older sign-in of the user, with its own family. */
  function seedOldRefreshToken(): RefreshToken {
    const token = RefreshToken.issue({
      id: "old-token-1",
      userId: USER_ID,
      tokenHash: TokenHash.create(new Uint8Array(32).fill(200)),
      familyId: "old-family-1",
      familyExpiresAt: RefreshToken.familyExpiresAtFor(T0),
      ip: null,
      userAgent: null,
      now: T0,
    });
    store.refreshTokens.set(token.id, token);
    return token;
  }

  function storedUser(id: UserId = USER_ID): User {
    const user = store.users.get(id.value);
    if (user === undefined) {
      throw new Error("expected the user to be stored");
    }
    return user;
  }

  function expectNothingWritten(): void {
    expect(store.users.size).toBe(0);
    expect(store.externalLogins.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
    expect(accessTokens.signed).toHaveLength(0);
  }

  return {
    store,
    clock,
    accessTokens,
    sealer,
    comparer,
    google,
    lookup,
    transaction,
    tokens,
    lockout,
    sealedState,
    run,
    googleSays,
    seedUser,
    seedLink,
    seedOldRefreshToken,
    storedUser,
    expectNothingWritten,
  };
}

describe("CompleteGoogleSignIn", () => {
  describe.each([
    ["the cookie is missing", { sealedState: null }],
    ["the cookie is empty", { sealedState: "" }],
    ["the cookie cannot be opened", { sealedState: "tampered-cookie" }],
  ])("when %s", (_name, override) => {
    it("fails with VF_OAUTH_STATE_INVALID when the cookie is missing, expired or cannot be opened", async () => {
      const t = setup();
      t.googleSays();

      const error = await rejection(t.run(override));

      expect(error).toMatchObject({ code: "VF_OAUTH_STATE_INVALID" });
      expect(t.google.exchangeRequests).toHaveLength(0);
      t.expectNothingWritten();
    });
  });

  it.each([
    ["one second after", STATE_LIFETIME_SECONDS + 1],
    ["exactly at", STATE_LIFETIME_SECONDS],
  ])(
    "fails with VF_OAUTH_STATE_INVALID when the cookie is expired (%s expiresAt)",
    async (_name, seconds) => {
      const t = setup();
      t.googleSays();
      t.clock.advanceSeconds(seconds);

      const error = await rejection(t.run());

      expect(error).toMatchObject({ code: "VF_OAUTH_STATE_INVALID" });
      expect(t.google.exchangeRequests).toHaveLength(0);
      t.expectNothingWritten();
    },
  );

  it("fails when the state differs from the cookie's", async () => {
    const t = setup();
    t.googleSays();

    const error = await rejection(t.run({ state: "state-2" }));

    expect(error).toMatchObject({ code: "VF_OAUTH_STATE_INVALID" });
    expect(t.google.exchangeRequests).toHaveLength(0);
    t.expectNothingWritten();
  });

  it("compares the state through the SecretComparer", async () => {
    const t = setup();
    t.googleSays();

    await t.run();

    expect(t.comparer.comparisons).toEqual([["state-1", "state-1"]]);
  });

  it("fails with VF_OAUTH_STATE_INVALID when Google rejects the code or ID token", async () => {
    const t = setup();
    t.google.answerWith({ outcome: "rejected" });

    const error = await rejection(t.run());

    expect(error).toMatchObject({ code: "VF_OAUTH_STATE_INVALID" });
    t.expectNothingWritten();
  });

  it("sends Google the sealed verifier and nonce", async () => {
    const t = setup();
    t.googleSays();

    await t.run({ code: "code-42" });

    expect(t.google.exchangeRequests).toEqual([
      { code: "code-42", codeVerifier: "verifier-1", nonce: "nonce-1" },
    ]);
  });

  it("fails when Google says the email is not verified", async () => {
    const t = setup();
    t.googleSays({ emailVerified: false });

    const error = await rejection(t.run());

    expect(error).toMatchObject({ code: "VF_OAUTH_EMAIL_UNVERIFIED" });
    t.expectNothingWritten();
  });

  it("fails when Google says the email is not verified, even for an existing account with that email", async () => {
    const t = setup();
    t.seedUser({ verified: false });
    t.googleSays({ emailVerified: false });

    const error = await rejection(t.run());

    expect(error).toMatchObject({ code: "VF_OAUTH_EMAIL_UNVERIFIED" });
    expect(t.store.externalLogins.size).toBe(0);
    expect(t.store.refreshTokens.size).toBe(0);
    expect(t.storedUser().isEmailVerified).toBe(false);
    expect(t.storedUser().passwordHash?.value).toBe(PASSWORD_HASH);
  });

  it("creates no user when the code exchange fails", async () => {
    const rejected = setup();
    rejected.google.answerWith({ outcome: "rejected" });
    await rejection(rejected.run());
    rejected.expectNothingWritten();

    const unavailable = setup();
    const failure = new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Google is unreachable.");
    unavailable.google.failWith(failure);

    const error = await rejection(unavailable.run());

    expect(error).toBe(failure);
    unavailable.expectNothingWritten();
  });

  it("signs in the user already linked to this Google subject", async () => {
    const t = setup();
    t.seedUser({ verified: true });
    t.seedLink();
    t.googleSays();

    const result = await t.run();

    expect(result.userId.equals(USER_ID)).toBe(true);
    expect(t.accessTokens.signed).toEqual([
      expect.objectContaining({ userId: USER_ID }),
    ]);
    expect(t.store.refreshTokens.size).toBe(1);
    expect(t.store.externalLogins.size).toBe(1);
    expect(t.store.users.size).toBe(1);
    expect(t.storedUser().lastLoginAt).toEqual(T0);
    expect(t.transaction.usersSeen.every((id) => id.equals(USER_ID))).toBe(true);
  });

  it("signs in a linked user even when the account is locked, and clears the lock", async () => {
    const t = setup();
    t.seedUser({ verified: true, failures: 5 });
    t.seedLink();
    t.googleSays();
    expect(t.storedUser().isLocked(T0)).toBe(true);

    await t.run();

    expect(t.storedUser().isLocked(T0)).toBe(false);
    expect(t.storedUser().failedLoginCount).toBe(0);
    expect(t.store.refreshTokens.size).toBe(1);
  });

  it("a linked user signs in even when Google now says the email is not verified", async () => {
    const t = setup();
    t.seedUser({ verified: true });
    t.seedLink();
    t.googleSays({ emailVerified: false });

    await t.run();

    expect(t.store.refreshTokens.size).toBe(1);
    expect(t.accessTokens.signed).toHaveLength(1);
    expect(t.store.externalLogins.size).toBe(1);
  });

  it("fails with VF_UNAUTHENTICATED when the linked user row is gone", async () => {
    const t = setup();
    t.lookup.answerExternalLoginWith(USER_ID);
    t.googleSays();

    const error = await rejection(t.run());

    expect(error).toMatchObject({ code: "VF_UNAUTHENTICATED" });
    t.expectNothingWritten();
  });

  it("refuses an unverified password account with VF_UNAUTHENTICATED and changes nothing", async () => {
    const t = setup();
    t.seedUser({ verified: false, failures: 5 });
    const old = t.seedOldRefreshToken();
    t.googleSays();
    const before = t.storedUser();
    const failedLoginCount = before.failedLoginCount;
    const lastLoginAt = before.lastLoginAt;

    const error = await rejection(t.run());

    expect(error).toMatchObject({ code: "VF_UNAUTHENTICATED" });
    const user = t.storedUser();
    expect(user.isEmailVerified).toBe(false);
    expect(user.passwordHash?.value).toBe(PASSWORD_HASH);
    expect(user.securityStamp).toBe("stamp-1");
    expect(user.failedLoginCount).toBe(failedLoginCount);
    expect(user.failedLoginCount).toBe(5);
    expect(user.isLocked(T0)).toBe(true);
    expect(user.lastLoginAt).toEqual(lastLoginAt);
    expect(t.store.externalLogins.size).toBe(0);
    expect(t.store.refreshTokens.size).toBe(1);
    expect(t.store.refreshTokens.get(old.id)?.revokedAt).toBeNull();
    expect(t.accessTokens.signed).toHaveLength(0);
  });

  it("links a verified password account with the same email", async () => {
    const t = setup();
    t.seedUser({ verified: true });
    t.googleSays();

    const result = await t.run();

    expect(result.userId.equals(USER_ID)).toBe(true);
    expect(t.store.users.size).toBe(1);
    expect(t.store.externalLogins.size).toBe(1);
    const [login] = [...t.store.externalLogins.values()];
    expect(login?.userId.equals(USER_ID)).toBe(true);
    expect(login?.provider).toBe("google");
    expect(login?.providerUserId).toBe(SUBJECT);
    expect(t.accessTokens.signed).toHaveLength(1);
    expect(t.storedUser().lastLoginAt).toEqual(T0);
  });

  it("linking keeps the password and the security stamp", async () => {
    const t = setup();
    t.seedUser({ verified: true });
    t.googleSays();

    await t.run();

    expect(t.storedUser().passwordHash?.value).toBe(PASSWORD_HASH);
    expect(t.storedUser().securityStamp).toBe("stamp-1");
    expect(t.transaction.repositories.users.lockedIds).toContain(USER_ID.value);
  });

  it("links an existing password account with the same email; its password and sessions are kept", async () => {
    const t = setup();
    t.seedUser({ verified: true });
    const old = t.seedOldRefreshToken();
    t.googleSays();

    const result = await t.run();

    expect(result.userId.equals(USER_ID)).toBe(true);
    expect(t.storedUser().passwordHash?.value).toBe(PASSWORD_HASH);
    expect(t.storedUser().securityStamp).toBe("stamp-1");
    expect(t.store.refreshTokens.get(old.id)?.revokedAt).toBeNull();
    expect(t.store.externalLogins.size).toBe(1);
    expect(t.accessTokens.signed).toHaveLength(1);
    expect(t.store.refreshTokens.size).toBe(2);
  });

  it("creates a verified user and an external login for a new email", async () => {
    const t = setup();
    t.googleSays({ email: "grace@example.com", name: "Grace Hopper" });

    const result = await t.run();

    expect(t.store.users.size).toBe(1);
    const user = [...t.store.users.values()][0];
    expect(user?.id.equals(result.userId)).toBe(true);
    expect(user?.email.equals(EmailAddress.create("grace@example.com"))).toBe(true);
    expect(user?.displayName.value).toBe("Grace Hopper");
    expect(user?.isEmailVerified).toBe(true);
    expect(user?.passwordHash).toBeNull();
    expect(user?.lastLoginAt).toEqual(T0);
    expect(user?.securityStamp).not.toBe("");
    const [login] = [...t.store.externalLogins.values()];
    expect(login?.userId.equals(result.userId)).toBe(true);
    expect(login?.provider).toBe("google");
    expect(login?.providerUserId).toBe(SUBJECT);
    expect(t.store.refreshTokens.size).toBe(1);
    expect(t.accessTokens.signed).toHaveLength(1);
    expect(t.transaction.usersSeen.every((id) => id.equals(result.userId))).toBe(true);
  });

  it.each([
    ["null", null],
    ["empty", ""],
    ["blank", "   "],
    ["over 100 characters", "n".repeat(101)],
    ["a control character", "a\u0007b"],
  ])(
    "a new user gets the email's local part when Google sends no valid name (%s)",
    async (_name, name) => {
      const t = setup();
      t.googleSays({ email: "grace.hopper@example.com", name });

      await t.run();

      expect([...t.store.users.values()][0]?.displayName.value).toBe("grace.hopper");
    },
  );

  it("a new user's fallback name is cut to 100 code points", async () => {
    const t = setup();
    t.googleSays({ email: `${"x".repeat(150)}@example.com`, name: null });

    await t.run();

    expect([...t.store.users.values()][0]?.displayName.value).toBe("x".repeat(100));
  });

  it("rolls back the new user when the external login cannot be added", async () => {
    const t = setup();
    // Another user already owns this Google subject, but the lookup did not see it.
    const other = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99");
    t.store.externalLogins.set(
      "link-other",
      ExternalLogin.create({
        id: "link-other",
        userId: other,
        provider: "google",
        providerUserId: SUBJECT,
        now: T0,
      }),
    );
    t.lookup.answerExternalLoginWith(null);
    t.googleSays({ email: "grace@example.com" });

    const error = await rejection(t.run());

    expect(error).toMatchObject({ code: "VF_CONFLICT" });
    expect(t.store.users.size).toBe(0);
    expect(t.store.externalLogins.size).toBe(1);
    expect(t.store.refreshTokens.size).toBe(0);
    expect(t.accessTokens.signed).toHaveLength(0);
  });

  it("returns the sealed return path", async () => {
    const t = setup();
    t.googleSays();

    const result = await t.run();

    expect(result.returnTo).toBe("/w/abc");
    expect(result.session.refreshToken.value).toBe("opaque-token-1");
    expect(result.session.accessToken.token).toBe("access-token-1");
  });
});
