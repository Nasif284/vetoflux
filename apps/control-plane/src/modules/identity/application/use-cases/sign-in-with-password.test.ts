import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { DisplayName } from "../../domain/display-name.ts";
import { Email } from "../../domain/email.ts";
import { LOCKOUT_POLICY } from "../../domain/lockout-policy.ts";
import { PlainPassword } from "../../domain/plain-password.ts";
import { User } from "../../domain/user.ts";
import { FakeAccessTokens } from "../../test/fakes/fake-access-tokens.ts";
import { FakePasswordHasher } from "../../test/fakes/fake-password-hasher.ts";
import { FakeSecureTokenFactory } from "../../test/fakes/fake-secure-token-factory.ts";
import { FixedClock } from "../../test/fakes/fixed-clock.ts";
import { InMemoryIdentityDb } from "../../test/fakes/in-memory-identity-db.ts";
import { RecordingSecurityEventLog } from "../../test/fakes/recording-security-event-log.ts";
import { SequentialIdGenerator } from "../../test/fakes/sequential-id-generator.ts";
import { SignInWithPassword } from "./sign-in-with-password.ts";
import { StartSession, type ClientInfo } from "./start-session.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const CLIENT: ClientInfo = { ip: "203.0.113.7", userAgent: "Mozilla/5.0" };
const EMAIL = "ada@example.com";
const GOOD_PASSWORD = "correct horse battery";
const BAD_PASSWORD = "wrong horse battery!";
const MAX_FAILS = LOCKOUT_POLICY.maxFailedLogins;

function setup() {
  const db = new InMemoryIdentityDb();
  const hasher = new FakePasswordHasher();
  const tokens = new FakeSecureTokenFactory();
  const accessTokens = new FakeAccessTokens();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(NOW);
  const events = new RecordingSecurityEventLog();
  const startSession = new StartSession({ tokens, ids, accessTokens });
  const signIn = new SignInWithPassword({ db, hasher, clock, startSession, events });

  const signInWith = (email: string, password: string) =>
    signIn.execute({ email, password, client: CLIENT });

  /** Inserts a user with a password, without going through SignUp. */
  async function seedUser(email: string = EMAIL, password: string = GOOD_PASSWORD): Promise<User> {
    const passwordHash = await hasher.hash(PlainPassword.create(password));
    const user = User.register({
      id: ids.next(),
      email: Email.create(email),
      displayName: DisplayName.create("Ada"),
      passwordHash,
      securityStamp: "stamp-1",
      now: new Date(NOW),
    });
    await db.run(null, (stores) => stores.users.insert(user));
    return user;
  }

  /** Inserts a user who signs in only through Google: no password hash. */
  async function seedGoogleOnlyUser(email: string = EMAIL): Promise<User> {
    const user = User.restore({
      id: ids.next(),
      email: Email.create(email),
      displayName: DisplayName.create("Ada"),
      passwordHash: null,
      hasExternalLogin: true,
      emailVerifiedAt: new Date(NOW),
      securityStamp: "stamp-1",
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date(NOW),
      updatedAt: new Date(NOW),
      version: 0,
    });
    await db.run(null, (stores) => stores.users.insert(user));
    return user;
  }

  function storedUser(): User {
    const user = db.users()[0];
    if (user === undefined) {
      throw new Error("no user stored");
    }
    return user;
  }

  /** Five wrong passwords in a row: the account is locked afterwards. */
  async function failUntilLocked(): Promise<void> {
    for (let attempt = 0; attempt < MAX_FAILS; attempt += 1) {
      await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    }
  }

  return {
    db,
    hasher,
    clock,
    events,
    accessTokens,
    signInWith,
    seedUser,
    seedGoogleOnlyUser,
    storedUser,
    failUntilLocked,
  };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

async function domainErrorOf(promise: Promise<unknown>): Promise<DomainError> {
  const error = await rejectionOf(promise);
  expect(error).toBeInstanceOf(DomainError);
  return error as DomainError;
}

async function expectDomainError(promise: Promise<unknown>, code: string): Promise<void> {
  expect((await domainErrorOf(promise)).code).toBe(code);
}

describe("SignInWithPassword: validation", () => {
  it("refuses a malformed email with VF_VALIDATION_FAILED before any hashing", async () => {
    const { hasher, signInWith } = setup();
    await expectDomainError(signInWith("not-an-email", GOOD_PASSWORD), "VF_VALIDATION_FAILED");
    expect(hasher.verifyCalls).toBe(0);
  });

  it("refuses an 11 character password with VF_VALIDATION_FAILED before any hashing", async () => {
    const { hasher, seedUser, signInWith } = setup();
    await seedUser();
    await expectDomainError(signInWith(EMAIL, "a".repeat(11)), "VF_VALIDATION_FAILED");
    expect(hasher.verifyCalls).toBe(0);
  });

  it("refuses a 129 character password before it can reach Argon2", async () => {
    const { hasher, seedUser, signInWith } = setup();
    await seedUser();
    await expectDomainError(signInWith(EMAIL, "a".repeat(129)), "VF_VALIDATION_FAILED");
    expect(hasher.verifyCalls).toBe(0);
  });
});

describe("SignInWithPassword: failures", () => {
  // spec §11 use-case test 1
  it("returns VF_INVALID_CREDENTIALS for an unknown email and still runs one password verify", async () => {
    const { hasher, signInWith } = setup();
    await expectDomainError(
      signInWith("nobody@example.com", GOOD_PASSWORD),
      "VF_INVALID_CREDENTIALS",
    );
    expect(hasher.verifyCalls).toBe(1);
  });

  it("returns VF_INVALID_CREDENTIALS for a Google-only user after one verify", async () => {
    const { hasher, seedGoogleOnlyUser, signInWith } = setup();
    await seedGoogleOnlyUser();
    await expectDomainError(signInWith(EMAIL, GOOD_PASSWORD), "VF_INVALID_CREDENTIALS");
    expect(hasher.verifyCalls).toBe(1);
  });

  it("returns VF_INVALID_CREDENTIALS for a wrong password after one verify", async () => {
    const { hasher, seedUser, signInWith } = setup();
    await seedUser();
    await expectDomainError(signInWith(EMAIL, BAD_PASSWORD), "VF_INVALID_CREDENTIALS");
    expect(hasher.verifyCalls).toBe(1);
  });

  it("returns VF_INVALID_CREDENTIALS for a locked user with the RIGHT password, after one verify", async () => {
    const { hasher, seedUser, signInWith, failUntilLocked } = setup();
    await seedUser();
    await failUntilLocked();
    const before = hasher.verifyCalls;

    await expectDomainError(signInWith(EMAIL, GOOD_PASSWORD), "VF_INVALID_CREDENTIALS");

    expect(hasher.verifyCalls - before).toBe(1);
  });

  // spec §11 use-case test 2
  it("returns the same error for a Google-only user, a locked user, a wrong password and an unknown email", async () => {
    const unknown = setup();
    const google = setup();
    await google.seedGoogleOnlyUser();
    const wrong = setup();
    await wrong.seedUser();
    const locked = setup();
    await locked.seedUser();
    await locked.failUntilLocked();

    const errors = [
      await domainErrorOf(unknown.signInWith("nobody@example.com", GOOD_PASSWORD)),
      await domainErrorOf(google.signInWith(EMAIL, GOOD_PASSWORD)),
      await domainErrorOf(wrong.signInWith(EMAIL, BAD_PASSWORD)),
      await domainErrorOf(locked.signInWith(EMAIL, GOOD_PASSWORD)),
    ];

    for (const error of errors) {
      expect(error.code).toBe("VF_INVALID_CREDENTIALS");
      expect(error.message).toBe(errors[0]?.message);
    }
  });

  // spec §11 use-case test 3
  it("does not reveal lock state in the error", async () => {
    const { seedUser, signInWith, failUntilLocked } = setup();
    await seedUser();
    const wrongPassword = await domainErrorOf(signInWith(EMAIL, BAD_PASSWORD));
    await failUntilLocked();
    const whileLocked = await domainErrorOf(signInWith(EMAIL, GOOD_PASSWORD));

    expect(whileLocked.code).toBe(wrongPassword.code);
    expect(whileLocked.message).toBe(wrongPassword.message);
    expect(whileLocked.message.toLowerCase()).not.toContain("lock");
  });

  it("saves the failed login count even though the call throws", async () => {
    const { seedUser, signInWith, storedUser } = setup();
    await seedUser();

    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    expect(storedUser().failedLoginCount).toBe(1);

    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    expect(storedUser().failedLoginCount).toBe(2);
  });

  it("issues no session after a wrong password", async () => {
    const { db, seedUser, signInWith } = setup();
    await seedUser();
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    expect(db.refreshTokens()).toHaveLength(0);
  });

  // spec §11 use-case test 4
  it("locks the account on the 5th failure and refuses the correct password while locked", async () => {
    const { db, clock, seedUser, signInWith, storedUser } = setup();
    await seedUser();

    for (let attempt = 1; attempt < MAX_FAILS; attempt += 1) {
      await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
      expect(storedUser().lockedUntil).toBeNull();
    }
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    expect(storedUser().lockedUntil).toEqual(
      new Date(clock.now().getTime() + LOCKOUT_POLICY.lockoutMs),
    );

    await expectDomainError(signInWith(EMAIL, GOOD_PASSWORD), "VF_INVALID_CREDENTIALS");
    expect(db.refreshTokens()).toHaveLength(0);
  });

  it("does not count attempts made while locked, so a lock cannot be extended", async () => {
    const { clock, seedUser, signInWith, storedUser, failUntilLocked } = setup();
    await seedUser();
    await failUntilLocked();
    const lockedUntil = storedUser().lockedUntil;

    clock.advance(60 * 1000);
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));

    expect(storedUser().lockedUntil).toEqual(lockedUntil);
    expect(storedUser().failedLoginCount).toBe(MAX_FAILS);
  });

  it("accepts the correct password once the lock has ended and resets the counter and the lock", async () => {
    const { clock, seedUser, signInWith, storedUser, failUntilLocked } = setup();
    await seedUser();
    await failUntilLocked();

    clock.advance(LOCKOUT_POLICY.lockoutMs);
    const { user } = await signInWith(EMAIL, GOOD_PASSWORD);

    expect(user.failedLoginCount).toBe(0);
    expect(storedUser().failedLoginCount).toBe(0);
    expect(storedUser().lockedUntil).toBeNull();
  });
});

describe("SignInWithPassword: success", () => {
  it("returns the user and a session, and saves the successful login", async () => {
    const { db, clock, accessTokens, seedUser, signInWith, storedUser } = setup();
    const seeded = await seedUser();
    // Two earlier failures, to prove success resets the count.
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    clock.advance(1000);

    const { user, session } = await signInWith(EMAIL, GOOD_PASSWORD);

    expect(user.id).toBe(seeded.id);
    expect(storedUser().lastLoginAt).toEqual(clock.now());
    expect(storedUser().failedLoginCount).toBe(0);
    expect(db.refreshTokens()).toHaveLength(1);
    expect(db.refreshTokens()[0]?.userId).toBe(seeded.id);
    expect(await accessTokens.verify(session.accessToken, clock.now())).toEqual({
      status: "valid",
      userId: seeded.id,
    });
  });

  it("finds the user whatever the letter case of the email", async () => {
    const { seedUser, signInWith } = setup();
    const seeded = await seedUser("ada@example.com");
    const { user } = await signInWith("ADA@Example.COM", GOOD_PASSWORD);
    expect(user.id).toBe(seeded.id);
  });

  it("lets an unverified user sign in", async () => {
    const { seedUser, signInWith, storedUser } = setup();
    await seedUser();
    expect(storedUser().emailVerifiedAt).toBeNull();
    const { user } = await signInWith(EMAIL, GOOD_PASSWORD);
    expect(user.emailVerifiedAt).toBeNull();
  });

  it("stores the client ip and user agent with the refresh token", async () => {
    const { db, seedUser, signInWith } = setup();
    await seedUser();
    await signInWith(EMAIL, GOOD_PASSWORD);
    expect(db.refreshTokens()[0]?.ip).toBe(CLIENT.ip);
    expect(db.refreshTokens()[0]?.userAgent).toBe(CLIENT.userAgent);
  });

  // spec §11 use-case test 5
  it("rehashes the password when the hashing parameters changed", async () => {
    const { hasher, seedUser, signInWith, storedUser } = setup();
    await seedUser();
    const oldHash = storedUser().passwordHash;
    hasher.parametersVersion = 2;

    await signInWith(EMAIL, GOOD_PASSWORD);

    const newHash = storedUser().passwordHash;
    expect(newHash).not.toBeNull();
    expect(newHash).not.toBe(oldHash);
    expect(hasher.needsRehash(newHash ?? "")).toBe(false);
    expect(await hasher.verify(newHash ?? "", PlainPassword.create(GOOD_PASSWORD))).toBe(true);
  });

  it("leaves the password hash unchanged when no rehash is needed", async () => {
    const { seedUser, signInWith, storedUser } = setup();
    await seedUser();
    const oldHash = storedUser().passwordHash;
    await signInWith(EMAIL, GOOD_PASSWORD);
    expect(storedUser().passwordHash).toBe(oldHash);
  });

  it("does not rehash after a wrong password even when the parameters changed", async () => {
    const { hasher, seedUser, signInWith, storedUser } = setup();
    await seedUser();
    const oldHash = storedUser().passwordHash;
    hasher.parametersVersion = 2;
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    expect(storedUser().passwordHash).toBe(oldHash);
  });
});

describe("SignInWithPassword: security events", () => {
  it("logs unknown_email with no user id", async () => {
    const { events, signInWith } = setup();
    await rejectionOf(signInWith("nobody@example.com", GOOD_PASSWORD));
    expect(events.events).toEqual([
      { type: "signInFailed", userId: null, reason: "unknown_email" },
    ]);
  });

  it("logs no_password for a Google-only user", async () => {
    const { events, seedGoogleOnlyUser, signInWith } = setup();
    const user = await seedGoogleOnlyUser();
    await rejectionOf(signInWith(EMAIL, GOOD_PASSWORD));
    expect(events.events).toEqual([
      { type: "signInFailed", userId: user.id, reason: "no_password" },
    ]);
  });

  it("logs wrong_password with the user id", async () => {
    const { events, seedUser, signInWith } = setup();
    const user = await seedUser();
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    expect(events.events).toEqual([
      { type: "signInFailed", userId: user.id, reason: "wrong_password" },
    ]);
  });

  it("logs wrong_password then accountLocked on the failure that locks", async () => {
    const { events, clock, seedUser, failUntilLocked } = setup();
    const user = await seedUser();
    await failUntilLocked();

    const all = events.events;
    expect(all).toHaveLength(MAX_FAILS + 1);
    expect(all.at(-2)).toEqual({
      type: "signInFailed",
      userId: user.id,
      reason: "wrong_password",
    });
    expect(all.at(-1)).toEqual({
      type: "accountLocked",
      userId: user.id,
      lockedUntil: new Date(clock.now().getTime() + LOCKOUT_POLICY.lockoutMs),
    });
    expect(all.filter((event) => event.type === "accountLocked")).toHaveLength(1);
  });

  it("logs locked for an attempt while locked, even with the right password", async () => {
    const { events, seedUser, signInWith, failUntilLocked } = setup();
    const user = await seedUser();
    await failUntilLocked();
    const before = events.events.length;

    await rejectionOf(signInWith(EMAIL, GOOD_PASSWORD));

    expect(events.events.slice(before)).toEqual([
      { type: "signInFailed", userId: user.id, reason: "locked" },
    ]);
  });

  it("logs no event for a successful sign-in", async () => {
    const { events, seedUser, signInWith } = setup();
    await seedUser();
    await signInWith(EMAIL, GOOD_PASSWORD);
    expect(events.events).toHaveLength(0);
  });

  it("never puts the email or the password in an event or an error message", async () => {
    const { events, seedUser, seedGoogleOnlyUser, signInWith, failUntilLocked } = setup();
    await seedUser();
    await seedGoogleOnlyUser("google@example.com");
    const messages: string[] = [];

    messages.push((await domainErrorOf(signInWith(EMAIL, BAD_PASSWORD))).message);
    messages.push((await domainErrorOf(signInWith("nobody@example.com", GOOD_PASSWORD))).message);
    messages.push((await domainErrorOf(signInWith("google@example.com", GOOD_PASSWORD))).message);
    messages.push((await domainErrorOf(signInWith("not-an-email", GOOD_PASSWORD))).message);
    messages.push((await domainErrorOf(signInWith(EMAIL, "short"))).message);
    await failUntilLocked();
    messages.push((await domainErrorOf(signInWith(EMAIL, GOOD_PASSWORD))).message);

    const logged = JSON.stringify(events.events);
    const hidden = [EMAIL, "nobody@example.com", "google@example.com", GOOD_PASSWORD, BAD_PASSWORD];
    for (const value of hidden) {
      expect(logged).not.toContain(value);
      for (const message of messages) {
        expect(message).not.toContain(value);
      }
    }
  });
});

describe("SignInWithPassword: no unit of work during Argon2", () => {
  /** Records, at every hasher call, how many units of work are open. */
  function watchOpenRuns(db: InMemoryIdentityDb, hasher: FakePasswordHasher): number[] {
    const seen: number[] = [];
    hasher.onCall = () => {
      seen.push(db.openRuns);
    };
    return seen;
  }

  it("runs no hasher call inside a unit of work for an unknown email", async () => {
    const { db, hasher, signInWith } = setup();
    const seen = watchOpenRuns(db, hasher);
    await rejectionOf(signInWith("nobody@example.com", GOOD_PASSWORD));
    expect(seen).toEqual([0]);
  });

  it("runs no hasher call inside a unit of work for a Google-only user", async () => {
    const { db, hasher, seedGoogleOnlyUser, signInWith } = setup();
    await seedGoogleOnlyUser();
    const seen = watchOpenRuns(db, hasher);
    await rejectionOf(signInWith(EMAIL, GOOD_PASSWORD));
    expect(seen).toEqual([0]);
  });

  it("runs no hasher call inside a unit of work for a locked user", async () => {
    const { db, hasher, seedUser, signInWith, failUntilLocked } = setup();
    await seedUser();
    await failUntilLocked();
    const seen = watchOpenRuns(db, hasher);
    await rejectionOf(signInWith(EMAIL, GOOD_PASSWORD));
    expect(seen).toEqual([0]);
  });

  it("runs no hasher call inside a unit of work for a wrong password", async () => {
    const { db, hasher, seedUser, signInWith } = setup();
    await seedUser();
    const seen = watchOpenRuns(db, hasher);
    await rejectionOf(signInWith(EMAIL, BAD_PASSWORD));
    expect(seen).toEqual([0]);
  });

  it("runs no hasher call inside a unit of work for a right password", async () => {
    const { db, hasher, seedUser, signInWith } = setup();
    await seedUser();
    const seen = watchOpenRuns(db, hasher);
    await signInWith(EMAIL, GOOD_PASSWORD);
    expect(seen).toEqual([0]);
  });

  it("runs neither verify nor rehash inside a unit of work for a right password needing rehash", async () => {
    const { db, hasher, seedUser, signInWith } = setup();
    await seedUser();
    hasher.parametersVersion = 2;
    const seen = watchOpenRuns(db, hasher);
    await signInWith(EMAIL, GOOD_PASSWORD);
    // One call for verify, one for the rehash.
    expect(seen).toEqual([0, 0]);
  });
});

/**
 * Runs `change` in its own unit of work, from inside a hasher call. If the sign-in still holds a
 * unit of work at that moment, `change` can never start (runs go one at a time), so this fails
 * fast instead of hanging: that is the bug these tests exist to catch.
 */
async function changeWhileHashing(
  db: InMemoryIdentityDb,
  change: () => Promise<void>,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const stuck = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error("a unit of work was still open during the password check"));
    }, 300);
  });
  try {
    await Promise.race([change(), stuck]);
  } finally {
    clearTimeout(timer);
  }
  expect(db.openRuns).toBe(0);
}

describe("SignInWithPassword: the user changes while the password is checked", () => {
  it("refuses a right password if the account became locked between the lookup and the save", async () => {
    const { db, hasher, clock, seedUser, signInWith } = setup();
    const seeded = await seedUser();
    hasher.onCall = async () => {
      hasher.onCall = null;
      await changeWhileHashing(db, () =>
        db.run(seeded.id, async (stores) => {
          const user = await stores.users.findById(seeded.id);
          if (user === null) {
            throw new Error("user vanished");
          }
          for (let attempt = 0; attempt < MAX_FAILS; attempt += 1) {
            user.recordFailedLogin(clock.now());
          }
          await stores.users.update(user);
        }),
      );
    };

    await expectDomainError(signInWith(EMAIL, GOOD_PASSWORD), "VF_INVALID_CREDENTIALS");

    expect(db.refreshTokens()).toHaveLength(0);
  });

  it("refuses a right password if the stored password hash changed, and does not count it as a failed login", async () => {
    const { db, hasher, clock, seedUser, signInWith, storedUser } = setup();
    const seeded = await seedUser();
    hasher.onCall = async () => {
      hasher.onCall = null;
      const newHash = await hasher.hash(PlainPassword.create("a brand new password"));
      await changeWhileHashing(db, () =>
        db.run(seeded.id, async (stores) => {
          const user = await stores.users.findById(seeded.id);
          if (user === null) {
            throw new Error("user vanished");
          }
          user.upgradePasswordHash(newHash, clock.now());
          await stores.users.update(user);
        }),
      );
    };

    await expectDomainError(signInWith(EMAIL, GOOD_PASSWORD), "VF_INVALID_CREDENTIALS");

    expect(db.refreshTokens()).toHaveLength(0);
    expect(storedUser().failedLoginCount).toBe(0);
  });

  it("counts both of two parallel wrong passwords, with no lost update", async () => {
    const { seedUser, signInWith, storedUser } = setup();
    await seedUser();

    await Promise.all([
      rejectionOf(signInWith(EMAIL, BAD_PASSWORD)),
      rejectionOf(signInWith(EMAIL, BAD_PASSWORD)),
    ]);

    expect(storedUser().failedLoginCount).toBe(2);
  });
});
