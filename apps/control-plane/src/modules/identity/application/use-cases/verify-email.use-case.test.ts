import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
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
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import { VerifyEmail } from "./verify-email.use-case.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const EMAIL_VERIFY = ActionTokenPurpose.create("email_verify");
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");
const MS_PER_MINUTE = 60_000;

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

function setup(
  options: { lookup?: (store: InMemoryIdentityStore) => IdentityLookupRepository } = {},
) {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const lookup = options.lookup?.(store) ?? new InMemoryIdentityLookupRepository(store);
  const verifyEmail = new VerifyEmail({ lookup, transaction, tokens, clock });

  /** Seeds an unverified user, or one verified at `verifiedAt`. */
  function seedUser(options: { id?: UserId; email?: string; verifiedAt?: Date } = {}): User {
    const user = registeredUser(options.id ?? USER_ID, options.email ?? "ada@example.com");
    if (options.verifiedAt !== undefined) {
      user.markEmailVerified(options.verifiedAt);
    }
    store.users.set(user.id.value, user);
    return user;
  }

  /** Seeds an action token and returns the link value that carries it. */
  function seedToken(
    options: {
      userId?: UserId;
      purpose?: ActionTokenPurpose;
      issuedAt?: Date;
      usedAt?: Date;
    } = {},
  ): { value: string; row: ActionToken } {
    const issued = tokens.create();
    const purpose = options.purpose ?? EMAIL_VERIFY;
    const row = ActionToken.issue({
      id: `0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e9${String(tokens.issued.length).padStart(3, "0")}`,
      userId: options.userId ?? USER_ID,
      purpose,
      tokenHash: issued.hash,
      requestedIp: "203.0.113.7",
      now: options.issuedAt ?? T0,
    });
    if (options.usedAt !== undefined) {
      row.consume(purpose, options.usedAt);
    }
    store.actionTokens.set(row.id, row);
    return { value: issued.value, row };
  }

  function storedUser(id: UserId = USER_ID): User {
    const user = store.users.get(id.value);
    if (user === undefined) {
      throw new Error("expected the user to be stored");
    }
    return user;
  }

  function storedToken(row: ActionToken): ActionToken {
    const token = store.actionTokens.get(row.id);
    if (token === undefined) {
      throw new Error("expected the action token to be stored");
    }
    return token;
  }

  async function failureOf(value: string): Promise<DomainError> {
    try {
      await verifyEmail.execute({ token: value });
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected VerifyEmail to fail");
  }

  return {
    store,
    transaction,
    clock,
    verifyEmail,
    seedUser,
    seedToken,
    storedUser,
    storedToken,
    failureOf,
  };
}

describe("VerifyEmail", () => {
  it("fails with VF_TOKEN_INVALID for an unknown token and leaves the user unverified", async () => {
    const { verifyEmail, seedUser, storedUser } = setup();
    seedUser();

    await expect(verifyEmail.execute({ token: "never-issued" })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(storedUser().emailVerifiedAt).toBeNull();
  });

  it("fails with VF_TOKEN_INVALID for an empty token string", async () => {
    const { verifyEmail, transaction, seedUser, seedToken, storedUser } = setup();
    seedUser();
    seedToken();

    await expect(verifyEmail.execute({ token: "" })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(transaction.usersSeen).toHaveLength(0);
    expect(storedUser().emailVerifiedAt).toBeNull();
  });

  it("fails with VF_TOKEN_INVALID for a used token and leaves the user unverified", async () => {
    const { verifyEmail, seedUser, seedToken, storedUser, storedToken } = setup();
    seedUser();
    const used = seedToken({ usedAt: new Date(T0.getTime() - MS_PER_MINUTE) });

    await expect(verifyEmail.execute({ token: used.value })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(storedUser().emailVerifiedAt).toBeNull();
    expect(storedToken(used.row).usedAt?.toISOString()).toBe(
      new Date(T0.getTime() - MS_PER_MINUTE).toISOString(),
    );
  });

  it("fails with VF_TOKEN_INVALID at exactly expires_at (24 hours) and leaves the user unverified", async () => {
    const { clock, verifyEmail, seedUser, seedToken, storedUser, storedToken } = setup();
    seedUser();
    const token = seedToken();
    clock.advanceSeconds(ACTION_TOKEN_LIFETIME_MINUTES.email_verify * 60);

    await expect(verifyEmail.execute({ token: token.value })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(storedUser().emailVerifiedAt).toBeNull();
    expect(storedToken(token.row).usedAt).toBeNull();
  });

  it("fails with VF_TOKEN_INVALID for a password_reset token and does not mark it used", async () => {
    const { verifyEmail, seedUser, seedToken, storedUser, storedToken } = setup();
    seedUser();
    const reset = seedToken({ purpose: PASSWORD_RESET });

    await expect(verifyEmail.execute({ token: reset.value })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(storedToken(reset.row).usedAt).toBeNull();
    expect(storedUser().emailVerifiedAt).toBeNull();
  });

  it("fails with VF_TOKEN_INVALID when the lookup finds a user but the token row is gone", async () => {
    const { store, transaction, verifyEmail, seedUser } = setup({
      lookup: (store) => {
        const lookup = new InMemoryIdentityLookupRepository(store);
        lookup.answerActionTokenWith(USER_ID);
        return lookup;
      },
    });
    seedUser();

    await expect(verifyEmail.execute({ token: "deleted-meanwhile" })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(transaction.usersSeen.map((id) => id.value)).toEqual([USER_ID.value]);
    expect(store.actionTokens.size).toBe(0);
  });

  it("fails with VF_TOKEN_INVALID when the token belongs to another user than the lookup found", async () => {
    const { verifyEmail, seedUser, seedToken, storedUser, storedToken } = setup({
      lookup: (store) => {
        const lookup = new InMemoryIdentityLookupRepository(store);
        lookup.answerActionTokenWith(USER_ID);
        return lookup;
      },
    });
    seedUser();
    seedUser({ id: OTHER_USER_ID, email: "grace@example.com" });
    const foreign = seedToken({ userId: OTHER_USER_ID });

    await expect(verifyEmail.execute({ token: foreign.value })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(storedUser(USER_ID).emailVerifiedAt).toBeNull();
    expect(storedUser(OTHER_USER_ID).emailVerifiedAt).toBeNull();
    expect(storedToken(foreign.row).usedAt).toBeNull();
  });

  it("gives every failure the same message, so a caller cannot tell which rule failed", async () => {
    const { clock, seedUser, seedToken, failureOf } = setup();
    seedUser();
    const used = seedToken({ usedAt: T0 });
    const reset = seedToken({ purpose: PASSWORD_RESET });
    const expired = seedToken({ issuedAt: new Date(T0.getTime() - 25 * 60 * MS_PER_MINUTE) });

    const messages = [
      (await failureOf("never-issued")).message,
      (await failureOf("")).message,
      (await failureOf(used.value)).message,
      (await failureOf(reset.value)).message,
      (await failureOf(expired.value)).message,
    ];

    expect(clock.now().toISOString()).toBe(T0.toISOString());
    expect(new Set(messages).size).toBe(1);
    expect(messages[0]).toBeTruthy();
  });

  it("sets email_verified_at to now, marks the token used at now and returns the time", async () => {
    const { clock, verifyEmail, seedUser, seedToken, storedUser, storedToken } = setup();
    seedUser();
    const token = seedToken();
    clock.advanceSeconds(3600);
    const now = clock.now();

    const result = await verifyEmail.execute({ token: token.value });

    expect(result.emailVerifiedAt.toISOString()).toBe(now.toISOString());
    expect(storedUser().emailVerifiedAt?.toISOString()).toBe(now.toISOString());
    expect(storedToken(token.row).usedAt?.toISOString()).toBe(now.toISOString());
  });

  it("runs the work as the token's owner", async () => {
    const { transaction, verifyEmail, seedUser, seedToken } = setup();
    seedUser();
    const token = seedToken();

    await verifyEmail.execute({ token: token.value });

    expect(transaction.usersSeen.map((id) => id.value)).toEqual([USER_ID.value]);
  });

  it("fails a second use of the same link and keeps the verified time", async () => {
    const { clock, verifyEmail, seedUser, seedToken, storedUser } = setup();
    seedUser();
    const token = seedToken();
    clock.advanceSeconds(60);
    const firstTime = clock.now();
    await verifyEmail.execute({ token: token.value });
    clock.advanceSeconds(600);

    await expect(verifyEmail.execute({ token: token.value })).rejects.toMatchObject({
      code: "VF_TOKEN_INVALID",
    });

    expect(storedUser().emailVerifiedAt?.toISOString()).toBe(firstTime.toISOString());
  });

  it("succeeds for an already verified user, marks the token used and keeps the first time", async () => {
    const { clock, verifyEmail, seedUser, seedToken, storedUser, storedToken } = setup();
    const firstVerifiedAt = new Date(T0.getTime() - 3 * 60 * MS_PER_MINUTE);
    seedUser({ verifiedAt: firstVerifiedAt });
    const token = seedToken();
    clock.advanceSeconds(120);

    const result = await verifyEmail.execute({ token: token.value });

    expect(result.emailVerifiedAt.toISOString()).toBe(firstVerifiedAt.toISOString());
    expect(storedUser().emailVerifiedAt?.toISOString()).toBe(firstVerifiedAt.toISOString());
    expect(storedToken(token.row).usedAt?.toISOString()).toBe(clock.now().toISOString());
  });

  it("issues no session: no refresh-token rows are written", async () => {
    const { store, verifyEmail, seedUser, seedToken } = setup();
    seedUser();
    const token = seedToken();

    await verifyEmail.execute({ token: token.value });

    expect(store.refreshTokens.size).toBe(0);
  });
});
