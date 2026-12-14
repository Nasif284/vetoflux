import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeOpaqueTokenFactory } from "../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { recordCalls } from "../../../../../test/fakes/shared/services/call-recorder.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type {
  IdentityTransaction,
  SignupRepositories,
} from "../ports/services/identity-transaction.port.ts";
import { StartSignUpUseCase } from "./start-sign-up.use-case.ts";
import type { StartSignUp } from "../ports/use-cases/start-sign-up.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const SIGNUP_COMPLETE_PATH = "/signup/complete";
const LOGIN_PATH = "/login";
const IP = "198.51.100.9";
const NEW_EMAIL = "new@example.com";
const KNOWN_EMAIL = "ada@example.com";
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const settings = {
    dashboardOrigin: DASHBOARD_ORIGIN,
    signupCompletePath: SIGNUP_COMPLETE_PATH,
    loginPath: LOGIN_PATH,
  };
  const startSignUp = new StartSignUpUseCase({ transaction, tokens, ids, clock, settings });

  /** The same use case, with every call on the collaborators written to `log`. */
  function loggedStartSignUp(log: string[]): StartSignUp {
    const loggedTransaction: IdentityTransaction = {
      asUser: () => Promise.reject(new Error("StartSignUp must not open a user transaction")),
      asSignupToken: () =>
        Promise.reject(new Error("StartSignUp must not open a sign-up token transaction")),
      asNewUser: () =>
        Promise.reject(new Error("StartSignUp must not open a new-user transaction")),
      asSignup: (work) => {
        log.push("transaction.asSignup");
        return transaction.asSignup((repositories: SignupRepositories) =>
          work({
            signupRequests: recordCalls(repositories.signupRequests, "signupRequests", log),
            emailOutbox: recordCalls(repositories.emailOutbox, "emailOutbox", log),
            lookups: recordCalls(repositories.lookups, "lookups", log),
          }),
        );
      },
    };
    return new StartSignUpUseCase({
      transaction: loggedTransaction,
      tokens: recordCalls(tokens, "tokens", log),
      ids: recordCalls(ids, "ids", log),
      clock,
      settings,
    });
  }

  function seedUser(email: string = KNOWN_EMAIL): User {
    const user = User.registerWithPassword({
      id: USER_ID,
      email: EmailAddress.create(email),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: PasswordHash.create("$argon2id$fake$ada"),
      securityStamp: "stamp",
      now: T0,
    });
    store.users.set(user.id.value, user);
    return user;
  }

  async function failureOf(email: string): Promise<DomainError> {
    try {
      await startSignUp.execute({ email, ip: IP });
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected StartSignUp to fail");
  }

  function storedRequests() {
    return [...store.signupRequests.values()];
  }

  return {
    store,
    transaction,
    clock,
    tokens,
    ids,
    startSignUp,
    loggedStartSignUp,
    seedUser,
    failureOf,
    storedRequests,
  };
}

describe("StartSignUp", () => {
  it("rejects an invalid email before writing anything", async () => {
    const { store, transaction, tokens, ids, startSignUp } = setup();
    let transactionsOpened = 0;
    const originalAsSignup = transaction.asSignup.bind(transaction);
    transaction.asSignup = (work) => {
      transactionsOpened += 1;
      return originalAsSignup(work);
    };

    await expect(startSignUp.execute({ email: "not-an-email", ip: IP })).rejects.toBeInstanceOf(
      DomainError,
    );

    expect(transactionsOpened).toBe(0);
    expect(tokens.issued).toHaveLength(0);
    expect(ids.issued).toHaveLength(0);
    expect(store.signupRequests.size).toBe(0);
    expect(store.signupEmails).toHaveLength(0);
    expect(store.existingAccountEmails).toHaveLength(0);
  });

  it("fails with VF_RATE_LIMITED on the 4th start for one email within an hour, whether or not the email has an account", async () => {
    for (const hasAccount of [false, true]) {
      const { store, clock, startSignUp, seedUser, failureOf } = setup();
      if (hasAccount) {
        seedUser();
      }
      const email = hasAccount ? KNOWN_EMAIL : NEW_EMAIL;

      for (let i = 0; i < 3; i += 1) {
        await startSignUp.execute({ email, ip: IP });
      }
      expect((await failureOf(email)).code).toBe("VF_RATE_LIMITED");
      // A different letter case is the same email.
      expect((await failureOf(email.toUpperCase())).code).toBe("VF_RATE_LIMITED");

      expect(store.signupRequests.size).toBe(3);
      expect(store.signupEmails.length + store.existingAccountEmails.length).toBe(3);

      // Just over an hour later the 3 requests no longer count.
      clock.advanceSeconds(3600 + 1);
      await startSignUp.execute({ email, ip: IP });
      expect(store.signupRequests.size).toBe(4);
    }
  });

  it("for an email with an account: queues the existing-account email, no sign-up link, and changes no user", async () => {
    const { store, startSignUp, seedUser } = setup();
    const user = seedUser();

    await expect(
      startSignUp.execute({ email: "ADA@example.com", ip: IP }),
    ).resolves.toBeUndefined();

    expect(store.signupEmails).toHaveLength(0);
    expect(store.existingAccountEmails).toHaveLength(1);
    expect(store.existingAccountEmails[0]?.toEmail.value).toBe("ADA@example.com");
    expect(store.existingAccountEmails[0]?.loginUrl).toBe(`${DASHBOARD_ORIGIN}${LOGIN_PATH}`);
    expect(store.users.size).toBe(1);
    expect(store.users.get(USER_ID.value)).toBe(user);
  });

  it.each([
    ["a new email", false],
    ["an email with an account", true],
  ])(
    "for %s: the queued email carries the sign-up request's expiry as linkExpiresAt (spec Q20)",
    async (_name, hasAccount) => {
      const { store, startSignUp, storedRequests, seedUser } = setup();
      if (hasAccount) {
        seedUser();
      }

      await startSignUp.execute({ email: hasAccount ? "ADA@example.com" : NEW_EMAIL, ip: IP });

      const [stored] = storedRequests();
      const [queued] = hasAccount ? store.existingAccountEmails : store.signupEmails;
      expect(queued?.linkExpiresAt.toISOString()).toBe(stored?.expiresAt.toISOString());
      expect(queued?.linkExpiresAt.toISOString()).toBe(
        new Date(T0.getTime() + 60 * 60 * 1000).toISOString(),
      );
    },
  );

  it("for a new email: stores only the token hash and queues the sign-up link with the token in the fragment (#token=), never the query", async () => {
    const { store, tokens, startSignUp, storedRequests } = setup();

    await startSignUp.execute({ email: NEW_EMAIL, ip: IP });

    const [stored, ...rest] = storedRequests();
    expect(rest).toHaveLength(0);
    const issued = tokens.issued[0];
    expect(issued).toBeDefined();
    const value = issued?.value ?? "missing";
    expect(stored?.tokenHash.toBytes()).toEqual(issued?.hash.toBytes());
    expect(stored?.email.value).toBe(NEW_EMAIL);
    expect(stored?.requestedIp).toBe(IP);
    expect(stored?.createdAt.toISOString()).toBe(T0.toISOString());
    expect(stored?.usedAt).toBeNull();
    // Security: the plain token must not appear in any stored field.
    const storedFields = [
      stored?.id,
      stored?.email.value,
      stored?.requestedIp,
      Array.from(stored?.tokenHash.toBytes() ?? []).join(","),
    ].filter((field): field is string => typeof field === "string");
    for (const field of storedFields) {
      expect(field).not.toContain(value);
    }

    expect(store.existingAccountEmails).toHaveLength(0);
    expect(store.signupEmails).toHaveLength(1);
    expect(store.signupEmails[0]?.toEmail.value).toBe(NEW_EMAIL);
    const url = store.signupEmails[0]?.signupUrl ?? "";
    expect(url).toBe(
      `${DASHBOARD_ORIGIN}${SIGNUP_COMPLETE_PATH}#token=${encodeURIComponent(value)}`,
    );
    expect(url).toContain("#token=");
    expect(url).not.toContain("?");
  });

  it("writes nothing to users in either case", async () => {
    const { store, startSignUp, seedUser } = setup();
    const user = seedUser();

    await startSignUp.execute({ email: NEW_EMAIL, ip: IP });
    await startSignUp.execute({ email: KNOWN_EMAIL, ip: IP });

    expect(store.users.size).toBe(1);
    expect(store.users.get(USER_ID.value)).toBe(user);
    expect(store.actionTokens.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
    expect(store.externalLogins.size).toBe(0);
  });

  it("makes the same repository and service calls in both cases, except the email template", async () => {
    const withoutAccount: string[] = [];
    const first = setup();
    await first.loggedStartSignUp(withoutAccount).execute({ email: NEW_EMAIL, ip: IP });

    const withAccount: string[] = [];
    const second = setup();
    second.seedUser();
    await second.loggedStartSignUp(withAccount).execute({ email: KNOWN_EMAIL, ip: IP });

    expect(withoutAccount).toContain("transaction.asSignup");
    expect(withoutAccount).toContain("lookups.findUserIdByEmail");
    expect(withoutAccount).toContain("signupRequests.add");
    expect(withoutAccount).toContain("emailOutbox.enqueueSignupEmail");
    expect(withAccount).toContain("emailOutbox.enqueueExistingAccountEmail");
    const normalise = (log: string[]) =>
      log.map((entry) => (entry.startsWith("emailOutbox.enqueue") ? "emailOutbox.enqueue" : entry));
    expect(normalise(withAccount)).toEqual(normalise(withoutAccount));
  });

  it("writes nothing when the outbox insert fails", async () => {
    const { store, transaction, startSignUp } = setup();
    const failure = new Error("outbox unavailable");
    transaction.repositories.emailOutbox.failWith(failure);

    await expect(startSignUp.execute({ email: NEW_EMAIL, ip: IP })).rejects.toBe(failure);

    expect(store.signupRequests.size).toBe(0);
    expect(store.signupEmails).toHaveLength(0);
    expect(store.existingAccountEmails).toHaveLength(0);
  });
});
