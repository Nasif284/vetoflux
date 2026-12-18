import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakePasswordHasher } from "../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { RegisterInvitedUserUseCase } from "./register-invited-user.use-case.ts";
import type { RegisterInvitedUserInput } from "../ports/use-cases/register-invited-user.use-case.port.ts";
import { IssueSessionUseCase } from "./issue-session.use-case.ts";

const T0 = new Date("2026-12-18T10:00:00Z");
const ACCESS_TTL_SECONDS = 900;
const INVITE_EMAIL = "Invited.User@Example.com";
const STORED_EMAIL = "invited.user@example.com";
const EXISTING_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: ACCESS_TTL_SECONDS });
  const ids = new SequentialIdGenerator();
  const passwords = new FakePasswordHasher();
  const lookup = transaction.lookups;
  const issueSession = new IssueSessionUseCase({ tokens, accessTokens, ids, clock });
  const registerInvitedUser = new RegisterInvitedUserUseCase({
    transaction,
    lookup,
    passwords,
    ids,
    clock,
    issueSession,
  });

  const lookupCalls: string[] = [];
  const findUserIdByEmail = lookup.findUserIdByEmail.bind(lookup);
  lookup.findUserIdByEmail = (email) => {
    lookupCalls.push(email.value);
    return findUserIdByEmail(email);
  };

  const joinCalls: UserId[] = [];
  function joinWorkspace(userId: UserId): Promise<string> {
    joinCalls.push(userId);
    return Promise.resolve("joined-workspace");
  }

  function run(overrides: Partial<RegisterInvitedUserInput<string>> = {}) {
    return registerInvitedUser.execute<string>({
      email: INVITE_EMAIL,
      displayName: "Ada Lovelace",
      password: "correct horse battery",
      ip: "203.0.113.7",
      userAgent: "Mozilla/5.0",
      joinWorkspace,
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

  return {
    store,
    transaction,
    passwords,
    lookupCalls,
    joinCalls,
    joinWorkspace,
    run,
    addUserWithEmail,
  };
}

describe("RegisterInvitedUser", () => {
  it("rejects a short password and an invalid display name before any lookup or Argon2", async () => {
    const { store, transaction, passwords, lookupCalls, joinCalls, run } = setup();

    await expect(run({ password: "too short" })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });
    await expect(run({ displayName: "   " })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });

    expect(lookupCalls).toHaveLength(0);
    expect(passwords.hashed).toHaveLength(0);
    expect(transaction.newInvitedUsersSeen).toHaveLength(0);
    expect(joinCalls).toHaveLength(0);
    expect(store.users.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("fails with VF_CONFLICT when the email has an account, before Argon2", async () => {
    const { store, transaction, passwords, joinCalls, addUserWithEmail, run } = setup();
    addUserWithEmail(STORED_EMAIL);

    await expect(run()).rejects.toMatchObject({ code: "VF_CONFLICT" });

    expect(passwords.hashed).toHaveLength(0);
    expect(transaction.newInvitedUsersSeen).toHaveLength(0);
    expect(joinCalls).toHaveLength(0);
    expect(store.users.size).toBe(1);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("fails with VF_CONFLICT when the account appears during the transaction, and leaves nothing", async () => {
    const { store, transaction, passwords, joinCalls, addUserWithEmail, run } = setup();
    // The account shows up after the first check, while the password is being hashed.
    const hash = passwords.hash.bind(passwords);
    let afterAccountAppears: ReturnType<typeof store.snapshot> | null = null;
    passwords.hash = (password) => {
      addUserWithEmail(STORED_EMAIL);
      afterAccountAppears = store.snapshot();
      return hash(password);
    };

    await expect(run()).rejects.toMatchObject({ code: "VF_CONFLICT" });

    expect(transaction.newInvitedUsersSeen).toHaveLength(1);
    expect(store.snapshot()).toEqual(afterAccountAppears);
    expect(store.users.size).toBe(1);
    expect(joinCalls).toHaveLength(0);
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

  it("when joinWorkspace throws, leaves no user and no refresh token, and issues no session", async () => {
    const { store, transaction, run } = setup();
    const failure = new Error("invite was revoked");
    const before = store.snapshot();

    await expect(run({ joinWorkspace: () => Promise.reject(failure) })).rejects.toBe(failure);

    expect(transaction.newInvitedUsersSeen).toHaveLength(1);
    expect(store.snapshot()).toEqual(before);
    expect(store.users.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("creates a verified user, runs joinWorkspace inside the transaction, then issues the session", async () => {
    const { store, transaction, passwords, joinCalls, run } = setup();
    const openDuringJoin: boolean[] = [];
    const refreshTokensDuringJoin: number[] = [];

    const { user, session, joined } = await run({
      joinWorkspace: (userId) => {
        joinCalls.push(userId);
        openDuringJoin.push(transaction.isOpen);
        refreshTokensDuringJoin.push(store.refreshTokens.size);
        return Promise.resolve("joined-workspace");
      },
    });

    expect(joinCalls).toHaveLength(1);
    expect(openDuringJoin).toEqual([true]);
    expect(refreshTokensDuringJoin).toEqual([0]);
    expect(joinCalls[0]?.value).toBe(user.userId);
    expect(user.emailVerifiedAt).toEqual(T0);
    expect(user.email).toBe(INVITE_EMAIL);
    expect(user.displayName).toBe("Ada Lovelace");
    expect(joined).toBe("joined-workspace");
    expect(passwords.hashed).toEqual(["correct horse battery"]);
    expect(session.refreshToken.value).not.toBe("");
    expect(session.accessToken.token).not.toBe("");
    expect(store.users.size).toBe(1);
    const stored = store.users.get(user.userId);
    expect(stored?.emailVerifiedAt).toEqual(T0);
    const rows = [...store.refreshTokens.values()];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId.value).toBe(user.userId);
    expect(transaction.newInvitedUsersSeen).toHaveLength(1);
    expect(transaction.newInvitedUsersSeen[0]?.value).toBe(user.userId);
  });
});
