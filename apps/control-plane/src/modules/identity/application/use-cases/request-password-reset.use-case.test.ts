import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { FakeDelay } from "../../../../../test/fakes/identity/services/fake-delay.ts";
import { FakeRateLimiter } from "../../../../../test/fakes/identity/services/fake-rate-limiter.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { ActionToken } from "../../domain/entities/action-token.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { RateLimitScopes } from "../../domain/enums/rate-limit-scope.enum.ts";
import { LockoutPolicy } from "../../domain/services/lockout-policy.ts";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { SharedErrors } from "../../../../shared/domain/errors/shared.errors.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { RequestPasswordResetUseCase } from "./request-password-reset.use-case.ts";

const T0 = new Date("2026-12-22T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const RESET_PATH = "/reset-password";
const IP = "198.51.100.9";
const KNOWN_EMAIL = "Ada@Example.com";
const UNKNOWN_EMAIL = "nobody@example.com";
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const MIN_RESPONSE_MS = 400;
const PER_EMAIL = { limit: 3, windowSeconds: 3600 };
const PER_IP = { limit: 20, windowSeconds: 3600 };
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const rateLimiter = new FakeRateLimiter();
  const delay = new FakeDelay();
  const useCase = new RequestPasswordResetUseCase({
    lookup: transaction.lookups,
    transaction,
    tokens,
    rateLimiter,
    delay,
    ids,
    clock,
    settings: {
      dashboardOrigin: DASHBOARD_ORIGIN,
      resetPasswordPath: RESET_PATH,
      perEmail: PER_EMAIL,
      perIp: PER_IP,
      minResponseMs: MIN_RESPONSE_MS,
    },
  });

  function seedPasswordUser(): User {
    const user = User.registerWithPassword({
      id: USER_ID,
      email: EmailAddress.create(KNOWN_EMAIL),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: PasswordHash.create("$argon2id$fake$ada"),
      securityStamp: "stamp",
      now: T0,
    });
    store.users.set(user.id.value, user);
    return user;
  }

  function seedGoogleUser(): User {
    const user = User.registerFromGoogle({
      id: USER_ID,
      email: EmailAddress.create(KNOWN_EMAIL),
      displayName: DisplayName.create("Ada Lovelace"),
      securityStamp: "stamp",
      now: T0,
    });
    store.users.set(user.id.value, user);
    return user;
  }

  function seedOpenToken(id: string, byte: number): void {
    const token = ActionToken.issue({
      id,
      userId: USER_ID,
      purpose: PASSWORD_RESET,
      tokenHash: TokenHash.create(new Uint8Array(32).fill(byte)),
      requestedIp: IP,
      now: new Date(T0.getTime() - 60_000),
    });
    store.actionTokens.set(id, token);
  }

  function writesSoFar() {
    return {
      tokens: store.actionTokens.size,
      emails: store.passwordResetEmails.length,
      transactions: transaction.usersSeen.length,
    };
  }

  return {
    store,
    transaction,
    clock,
    tokens,
    rateLimiter,
    delay,
    useCase,
    seedPasswordUser,
    seedGoogleUser,
    seedOpenToken,
    writesSoFar,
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

const deadline = new Date(T0.getTime() + MIN_RESPONSE_MS);

describe("RequestPasswordResetUseCase", () => {
  it("rejects a malformed email before counting anything", async () => {
    const { useCase, rateLimiter, delay, writesSoFar } = setup();

    const error = await failureOf(() => useCase.execute({ email: "not-an-email", ip: IP }));

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(rateLimiter.hits).toHaveLength(0);
    expect(delay.deadlines).toHaveLength(0);
    expect(writesSoFar()).toEqual({ tokens: 0, emails: 0, transactions: 0 });
  });

  it("fails with VF_RATE_LIMITED and retryAfterSeconds on the 4th request for one email within the window, for an unknown email exactly as for an existing one", async () => {
    for (const known of [false, true]) {
      const { useCase, rateLimiter, seedPasswordUser, store } = setup();
      if (known) {
        seedPasswordUser();
      }
      rateLimiter.retryAfterSeconds = 2400;
      const email = known ? KNOWN_EMAIL : UNKNOWN_EMAIL;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await useCase.execute({ email, ip: `203.0.113.${String(attempt + 1)}` });
      }
      const emailsBefore = store.passwordResetEmails.length;

      const error = await failureOf(() => useCase.execute({ email, ip: "203.0.113.50" }));

      expect(error.code).toBe("VF_RATE_LIMITED");
      expect(error.retryAfterSeconds).toBe(2400);
      expect(store.passwordResetEmails).toHaveLength(emailsBefore);
      expect(rateLimiter.hits.at(-1)).toEqual({
        scope: RateLimitScopes.PASSWORD_FORGOT_BY_EMAIL,
        subject: email.toLowerCase(),
        ...PER_EMAIL,
      });
    }
  });

  it("counts A@x and a@x as one email", async () => {
    const { useCase, rateLimiter } = setup();

    await useCase.execute({ email: "Someone@Example.com", ip: IP });
    await useCase.execute({ email: "someone@example.com", ip: IP });
    await useCase.execute({ email: " SOMEONE@EXAMPLE.COM ", ip: IP });

    expect(
      rateLimiter.countOf(RateLimitScopes.PASSWORD_FORGOT_BY_EMAIL, "someone@example.com"),
    ).toBe(3);
    const error = await failureOf(() => useCase.execute({ email: "someone@EXAMPLE.com", ip: IP }));
    expect(error.code).toBe("VF_RATE_LIMITED");
  });

  it("fails with VF_RATE_LIMITED on the 21st request from one IP within the window", async () => {
    const { useCase, rateLimiter } = setup();
    for (let n = 0; n < 20; n += 1) {
      await useCase.execute({ email: `person${String(n)}@example.com`, ip: IP });
    }

    const error = await failureOf(() =>
      useCase.execute({ email: "person-21@example.com", ip: IP }),
    );

    expect(error.code).toBe("VF_RATE_LIMITED");
    expect(error.retryAfterSeconds).toBe(rateLimiter.retryAfterSeconds);
    expect(rateLimiter.countOf(RateLimitScopes.PASSWORD_FORGOT_BY_IP, IP)).toBe(21);
    expect(rateLimiter.hits.at(-1)?.scope).toBe(RateLimitScopes.PASSWORD_FORGOT_BY_IP);
    expect(rateLimiter.hits.at(-1)).toMatchObject(PER_IP);
  });

  it("fails with VF_DEPENDENCY_UNAVAILABLE and writes nothing when the rate limiter throws", async () => {
    const { useCase, rateLimiter, seedPasswordUser, writesSoFar } = setup();
    seedPasswordUser();
    rateLimiter.failWith(SharedErrors.rateLimiterUnavailable(new Error("database down")));

    const error = await failureOf(() => useCase.execute({ email: KNOWN_EMAIL, ip: IP }));

    expect(error.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(writesSoFar()).toEqual({ tokens: 0, emails: 0, transactions: 0 });
  });

  it("for an unknown email writes nothing and waits until the deadline", async () => {
    const { useCase, delay, writesSoFar } = setup();

    await useCase.execute({ email: UNKNOWN_EMAIL, ip: IP });

    expect(writesSoFar()).toEqual({ tokens: 0, emails: 0, transactions: 0 });
    expect(delay.deadlines).toEqual([deadline]);
  });

  it("for an existing account waits until the same deadline as for an unknown email", async () => {
    const { useCase, delay, seedPasswordUser, store } = setup();
    seedPasswordUser();

    await useCase.execute({ email: KNOWN_EMAIL, ip: IP });
    await useCase.execute({ email: UNKNOWN_EMAIL, ip: IP });

    expect(store.passwordResetEmails).toHaveLength(1);
    expect(delay.deadlines).toEqual([deadline, deadline]);
  });

  it("for an existing account stores only the token hash and queues the reset link with the token in the fragment (#token=), never the query", async () => {
    const { useCase, store, tokens, seedPasswordUser } = setup();
    seedPasswordUser();

    await useCase.execute({ email: KNOWN_EMAIL, ip: IP });

    const issued = tokens.issued[0];
    expect(issued).toBeDefined();
    const stored = [...store.actionTokens.values()];
    expect(stored).toHaveLength(1);
    const token = stored[0];
    expect(token?.tokenHash.toBytes()).toEqual(issued?.hash.toBytes());
    expect(token?.userId.equals(USER_ID)).toBe(true);
    expect(token?.purpose.value).toBe("password_reset");
    expect(token?.requestedIp).toBe(IP);
    expect(token?.expiresAt).toEqual(new Date(T0.getTime() + 30 * 60_000));
    expect(token?.usedAt).toBeNull();

    const email = store.passwordResetEmails[0];
    expect(email?.resetUrl).toBe(
      `${DASHBOARD_ORIGIN}${RESET_PATH}#token=${encodeURIComponent(issued?.value ?? "")}`,
    );
    expect(email?.resetUrl).not.toContain("?");
    expect(email?.linkExpiresAt).toEqual(token?.expiresAt);
  });

  it("marks every older open reset token of the user used", async () => {
    const { useCase, store, seedPasswordUser, seedOpenToken, transaction } = setup();
    seedPasswordUser();
    seedOpenToken("old-1", 101);
    seedOpenToken("old-2", 102);

    await useCase.execute({ email: KNOWN_EMAIL, ip: IP });

    expect(store.actionTokens.get("old-1")?.usedAt).toEqual(T0);
    expect(store.actionTokens.get("old-2")?.usedAt).toEqual(T0);
    const open = [...store.actionTokens.values()].filter((token) => token.usedAt === null);
    expect(open).toHaveLength(1);
    expect(transaction.repositories.users.lockedIds).toEqual([USER_ID.value]);
  });

  it("sends to the stored email address, not the typed casing", async () => {
    const { useCase, store, seedPasswordUser } = setup();
    seedPasswordUser();

    await useCase.execute({ email: "ada@example.COM", ip: IP });

    expect(store.passwordResetEmails[0]?.toEmail.value).toBe(KNOWN_EMAIL);
  });

  it("treats a Google-only account and a locked account like any other account", async () => {
    const google = setup();
    google.seedGoogleUser();
    await google.useCase.execute({ email: KNOWN_EMAIL, ip: IP });
    expect(google.store.passwordResetEmails).toHaveLength(1);
    expect(google.delay.deadlines).toEqual([deadline]);

    const locked = setup();
    const user = locked.seedPasswordUser();
    const policy = new LockoutPolicy();
    for (let n = 0; n < 5; n += 1) {
      user.recordFailedLogin(T0, policy);
    }
    expect(user.isLocked(T0)).toBe(true);
    await locked.useCase.execute({ email: KNOWN_EMAIL, ip: IP });
    expect(locked.store.passwordResetEmails).toHaveLength(1);
    expect(locked.delay.deadlines).toEqual([deadline]);
  });

  it("writes nothing when the outbox insert fails", async () => {
    const { useCase, transaction, seedPasswordUser, seedOpenToken, store } = setup();
    seedPasswordUser();
    seedOpenToken("old-1", 101);
    transaction.repositories.emailOutbox.failWith(new Error("insert refused"));

    await expect(useCase.execute({ email: KNOWN_EMAIL, ip: IP })).rejects.toThrow("insert refused");

    expect(store.actionTokens.size).toBe(1);
    expect(store.actionTokens.get("old-1")?.usedAt).toBeNull();
    expect(store.passwordResetEmails).toHaveLength(0);
  });
});
