import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import {
  ACTION_TOKEN_LIFETIME_MINUTES,
  ActionToken,
} from "../../domain/entities/action-token.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import { ResendVerificationEmail } from "./resend-verification-email.use-case.ts";
import { VerifyEmail } from "./verify-email.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const VERIFY_EMAIL_PATH = "/verify-email";
const IP = "198.51.100.9";
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const EMAIL_VERIFY = ActionTokenPurpose.create("email_verify");
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");
const MS_PER_MINUTE = 60_000;
const ONE_HOUR_MS = 60 * MS_PER_MINUTE;

function registeredUser(id: UserId, email: string): User {
  return User.registerWithPassword({
    id,
    email: EmailAddress.create(email),
    displayName: DisplayName.create("Ada Lovelace"),
    passwordHash: PasswordHash.create("$argon2id$fake$ada"),
    securityStamp: "stamp",
    now: T0,
  });
}

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const resend = new ResendVerificationEmail({
    transaction,
    tokens,
    ids,
    clock,
    settings: { dashboardOrigin: DASHBOARD_ORIGIN, verifyEmailPath: VERIFY_EMAIL_PATH },
  });
  const verifyEmail = new VerifyEmail({
    lookup: new InMemoryIdentityLookupRepository(store),
    transaction,
    tokens,
    clock,
  });
  let seededCount = 0;

  function seedUser(options: { id?: UserId; email?: string; verifiedAt?: Date } = {}): User {
    const user = registeredUser(options.id ?? USER_ID, options.email ?? "ada@example.com");
    if (options.verifiedAt !== undefined) {
      user.markEmailVerified(options.verifiedAt);
    }
    store.users.set(user.id.value, user);
    return user;
  }

  /** Seeds an action token (created at `createdAt`, default now) and returns its link value. */
  function seedToken(
    options: { userId?: UserId; purpose?: ActionTokenPurpose; createdAt?: Date } = {},
  ): { value: string; row: ActionToken } {
    const issued = tokens.create();
    seededCount += 1;
    const row = ActionToken.issue({
      id: `0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e9${String(seededCount).padStart(3, "0")}`,
      userId: options.userId ?? USER_ID,
      purpose: options.purpose ?? EMAIL_VERIFY,
      tokenHash: issued.hash,
      requestedIp: "203.0.113.7",
      now: options.createdAt ?? T0,
    });
    store.actionTokens.set(row.id, row);
    return { value: issued.value, row };
  }

  function seedTokensCreatedMinutesAgo(count: number, minutes: number, userId?: UserId): void {
    for (let i = 0; i < count; i += 1) {
      seedToken({ ...(userId ? { userId } : {}), createdAt: minutesAgo(minutes) });
    }
  }

  function minutesAgo(minutes: number): Date {
    return new Date(T0.getTime() - minutes * MS_PER_MINUTE);
  }

  function storedToken(row: ActionToken): ActionToken {
    const token = store.actionTokens.get(row.id);
    if (token === undefined) {
      throw new Error("expected the action token to be stored");
    }
    return token;
  }

  async function failureOf(userId: string = USER_ID.value): Promise<DomainError> {
    try {
      await resend.execute({ userId, ip: IP });
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected ResendVerificationEmail to fail");
  }

  /** The tokens other than the ones seeded before the call. */
  function newTokens(before: Set<string>): ActionToken[] {
    return [...store.actionTokens.values()].filter((token) => !before.has(token.id));
  }

  return {
    store,
    transaction,
    clock,
    tokens,
    resend,
    verifyEmail,
    seedUser,
    seedToken,
    seedTokensCreatedMinutesAgo,
    minutesAgo,
    storedToken,
    failureOf,
    newTokens,
  };
}

describe("ResendVerificationEmail", () => {
  it("fails with VF_ALREADY_VERIFIED for a verified user and writes nothing", async () => {
    const { store, seedUser, failureOf } = setup();
    seedUser({ verifiedAt: T0 });

    expect((await failureOf()).code).toBe("VF_ALREADY_VERIFIED");

    expect(store.actionTokens.size).toBe(0);
    expect(store.emailOutbox).toHaveLength(0);
  });

  it("fails with VF_UNAUTHENTICATED when the user does not exist and writes nothing", async () => {
    const { store, failureOf } = setup();

    expect((await failureOf()).code).toBe("VF_UNAUTHENTICATED");

    expect(store.actionTokens.size).toBe(0);
    expect(store.emailOutbox).toHaveLength(0);
  });

  it("fails with VF_RATE_LIMITED after 3 email_verify tokens in the last hour, writing nothing and keeping the open token", async () => {
    const { store, seedUser, seedToken, seedTokensCreatedMinutesAgo, storedToken, failureOf } =
      setup();
    seedUser();
    seedTokensCreatedMinutesAgo(2, 30);
    const open = seedToken({ createdAt: new Date(T0.getTime() - 5 * MS_PER_MINUTE) });

    expect((await failureOf()).code).toBe("VF_RATE_LIMITED");

    expect(store.actionTokens.size).toBe(3);
    expect(store.emailOutbox).toHaveLength(0);
    expect(storedToken(open.row).usedAt).toBeNull();
  });

  it("allows the resend when only 2 tokens were created in the last hour", async () => {
    const { store, resend, seedUser, seedTokensCreatedMinutesAgo } = setup();
    seedUser();
    seedTokensCreatedMinutesAgo(2, 10);

    await resend.execute({ userId: USER_ID.value, ip: IP });

    expect(store.actionTokens.size).toBe(3);
    expect(store.emailOutbox).toHaveLength(1);
  });

  it("counts a token created exactly 1 hour ago", async () => {
    const { seedUser, seedToken, seedTokensCreatedMinutesAgo, failureOf } = setup();
    seedUser();
    seedTokensCreatedMinutesAgo(2, 10);
    seedToken({ createdAt: new Date(T0.getTime() - ONE_HOUR_MS) });

    expect((await failureOf()).code).toBe("VF_RATE_LIMITED");
  });

  it("does not count a token created 1 hour and 1 ms ago", async () => {
    const { store, resend, seedUser, seedToken, seedTokensCreatedMinutesAgo } = setup();
    seedUser();
    seedTokensCreatedMinutesAgo(2, 10);
    seedToken({ createdAt: new Date(T0.getTime() - ONE_HOUR_MS - 1) });

    await resend.execute({ userId: USER_ID.value, ip: IP });

    expect(store.emailOutbox).toHaveLength(1);
  });

  it("counts only this user's email_verify tokens", async () => {
    const { store, resend, seedUser, seedToken, seedTokensCreatedMinutesAgo } = setup();
    seedUser();
    seedUser({ id: OTHER_USER_ID, email: "grace@example.com" });
    seedTokensCreatedMinutesAgo(3, 10, OTHER_USER_ID);
    for (let i = 0; i < 3; i += 1) {
      seedToken({ purpose: PASSWORD_RESET, createdAt: new Date(T0.getTime() - 10 * MS_PER_MINUTE) });
    }

    await resend.execute({ userId: USER_ID.value, ip: IP });

    expect(store.emailOutbox).toHaveLength(1);
    expect(store.emailOutbox[0]?.toEmail.value).toBe("ada@example.com");
  });

  it("writes nothing when the outbox insert fails", async () => {
    const { store, transaction, resend, seedUser, seedToken, storedToken } = setup();
    seedUser();
    const open = seedToken({ createdAt: new Date(T0.getTime() - 5 * MS_PER_MINUTE) });
    const failure = new Error("outbox unavailable");
    transaction.repositories.emailOutbox.failWith(failure);

    await expect(resend.execute({ userId: USER_ID.value, ip: IP })).rejects.toBe(failure);

    expect(store.actionTokens.size).toBe(1);
    expect(storedToken(open.row).usedAt).toBeNull();
    expect(store.emailOutbox).toHaveLength(0);
  });

  it("marks older open email_verify tokens used at now and leaves password_reset tokens alone", async () => {
    const { store, resend, seedUser, seedToken, storedToken } = setup();
    seedUser();
    const oldVerify = seedToken({ createdAt: new Date(T0.getTime() - 10 * MS_PER_MINUTE) });
    const reset = seedToken({ purpose: PASSWORD_RESET });

    await resend.execute({ userId: USER_ID.value, ip: IP });

    expect(storedToken(oldVerify.row).usedAt?.toISOString()).toBe(T0.toISOString());
    expect(storedToken(reset.row).usedAt).toBeNull();
    expect(store.actionTokens.size).toBe(3);
  });

  it("makes the old link fail in VerifyEmail while the new link verifies the user", async () => {
    const { store, tokens, resend, verifyEmail, seedUser, seedToken } = setup();
    seedUser();
    const old = seedToken({ createdAt: new Date(T0.getTime() - 10 * MS_PER_MINUTE) });

    await resend.execute({ userId: USER_ID.value, ip: IP });

    const fresh = tokens.issued[tokens.issued.length - 1];
    expect(fresh).toBeDefined();
    expect(fresh?.value).not.toBe(old.value);
    await expect(verifyEmail.execute({ token: old.value })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });
    await verifyEmail.execute({ token: fresh?.value ?? "missing" });
    expect(store.users.get(USER_ID.value)?.emailVerifiedAt).not.toBeNull();
  });

  it("stores only the hash of the new token, with purpose, expiry and ip, and queues the link", async () => {
    const { store, tokens, resend, seedUser, newTokens } = setup();
    seedUser();
    const before = new Set<string>();

    await resend.execute({ userId: USER_ID.value, ip: IP });

    const [stored, ...rest] = newTokens(before);
    expect(rest).toHaveLength(0);
    const issued = tokens.issued[0];
    expect(stored).toBeDefined();
    expect(issued).toBeDefined();
    expect(stored?.tokenHash.toBytes()).toEqual(issued?.hash.toBytes());
    const value = issued?.value ?? "missing";
    const storedFields = [
      stored?.id,
      stored?.userId.value,
      stored?.purpose.value,
      stored?.requestedIp,
      Array.from(stored?.tokenHash.toBytes() ?? []).join(","),
    ].filter((field): field is string => typeof field === "string");
    for (const field of storedFields) {
      expect(field).not.toContain(value);
    }
    expect(stored?.purpose.value).toBe("email_verify");
    expect(stored?.userId.value).toBe(USER_ID.value);
    expect(stored?.requestedIp).toBe(IP);
    expect(stored?.createdAt.toISOString()).toBe(T0.toISOString());
    expect(stored?.expiresAt.toISOString()).toBe(
      new Date(T0.getTime() + ACTION_TOKEN_LIFETIME_MINUTES.email_verify * MS_PER_MINUTE).toISOString(),
    );
    expect(store.emailOutbox).toHaveLength(1);
    expect(store.emailOutbox[0]?.toEmail.value).toBe("ada@example.com");
    expect(store.emailOutbox[0]?.verifyUrl).toBe(
      `${DASHBOARD_ORIGIN}${VERIFY_EMAIL_PATH}?token=${encodeURIComponent(value)}`,
    );
  });

  it("locks the user row so concurrent resends cannot both pass the count", async () => {
    const { transaction, resend, seedUser } = setup();
    seedUser();

    await resend.execute({ userId: USER_ID.value, ip: IP });

    expect(transaction.repositories.users.lockedIds).toEqual([USER_ID.value]);
  });
});
