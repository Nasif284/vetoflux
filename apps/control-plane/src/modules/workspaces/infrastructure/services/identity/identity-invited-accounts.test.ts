import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakePasswordHasher } from "../../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { IssueSessionUseCase } from "../../../../identity/application/use-cases/issue-session.use-case.ts";
import { RegisterInvitedUserUseCase } from "../../../../identity/application/use-cases/register-invited-user.use-case.ts";
import { User } from "../../../../identity/domain/entities/user.entity.ts";
import { DisplayName } from "../../../../identity/domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../../../identity/domain/value-objects/password-hash.value-object.ts";
import type { IInvitedAccountRequest } from "../../../application/ports/services/invited-accounts.port.ts";
import { IdentityInvitedAccounts } from "./identity-invited-accounts.ts";

const T0 = new Date("2026-12-18T10:00:00Z");
const INVITE_EMAIL = "Invited.User@Example.com";
const EXISTING_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const issueSession = new IssueSessionUseCase({
    tokens: new FakeOpaqueTokenFactory(),
    accessTokens: new FakeAccessTokens({ clock, ttlSeconds: 900 }),
    ids,
    clock,
  });
  const accounts = new IdentityInvitedAccounts({
    registerInvitedUser: new RegisterInvitedUserUseCase({
      transaction,
      lookup: transaction.lookups,
      passwords: new FakePasswordHasher(),
      ids,
      clock,
      issueSession,
    }),
  });

  const joinCalls: { userId: UserId; transactionOpen: boolean }[] = [];
  function request(
    overrides: Partial<IInvitedAccountRequest<string>> = {},
  ): IInvitedAccountRequest<string> {
    return {
      email: EmailAddress.create(INVITE_EMAIL),
      displayName: "Ada Lovelace",
      password: "correct horse battery",
      ip: "203.0.113.7",
      userAgent: "Mozilla/5.0",
      joinWorkspace: (userId) => {
        joinCalls.push({ userId, transactionOpen: transaction.isOpen });
        return Promise.resolve("joined-workspace");
      },
      ...overrides,
    };
  }

  return { store, transaction, accounts, joinCalls, request };
}

describe("IdentityInvitedAccounts", () => {
  it("creates the account for the invite's email, unchanged, and maps user and session without familyId", async () => {
    const { store, accounts, request } = setup();

    const result = await accounts.register(request());

    expect(result.user.email).toBe(INVITE_EMAIL);
    expect(result.user.displayName).toBe("Ada Lovelace");
    expect(result.user.emailVerifiedAt).toEqual(T0);
    expect(store.users.get(result.user.userId)).toBeDefined();
    expect(result.session.refreshToken.value).not.toBe("");
    expect(result.session.refreshToken.expiresAt).toBeInstanceOf(Date);
    expect(result.session.accessToken.token).not.toBe("");
    expect(result.session.accessToken.expiresAt).toBeInstanceOf(Date);
    expect(Object.keys(result.session).sort()).toEqual(["accessToken", "refreshToken"]);
    expect(Object.keys(result).sort()).toEqual(["joined", "session", "user"]);
  });

  it("runs joinWorkspace inside the identity transaction with the new user id and returns its value as joined", async () => {
    const { accounts, joinCalls, request } = setup();

    const result = await accounts.register(request());

    expect(joinCalls).toHaveLength(1);
    expect(joinCalls[0]?.transactionOpen).toBe(true);
    expect(joinCalls[0]?.userId.value).toBe(result.user.userId);
    expect(result.joined).toBe("joined-workspace");
  });

  it("propagates VF_CONFLICT from identity unchanged and never calls joinWorkspace", async () => {
    const { store, accounts, joinCalls, request } = setup();
    store.users.set(
      EXISTING_USER_ID.value,
      User.registerWithPassword({
        id: EXISTING_USER_ID,
        email: EmailAddress.create(INVITE_EMAIL),
        displayName: DisplayName.create("Existing Person"),
        passwordHash: PasswordHash.create("$argon2id$fake$existing"),
        securityStamp: "existing-stamp",
        now: T0,
      }),
    );

    await expect(accounts.register(request())).rejects.toMatchObject({ code: "VF_CONFLICT" });

    expect(joinCalls).toHaveLength(0);
    expect(store.users.size).toBe(1);
    expect(store.refreshTokens.size).toBe(0);
  });
});
