import { DomainError } from "@vetoflux/errors";
import { Email } from "../../domain/email.ts";
import { PlainPassword } from "../../domain/plain-password.ts";
import type { User } from "../../domain/user.ts";
import type { Clock } from "../ports/clock.ts";
import type { IdentityUnitOfWork } from "../ports/identity-unit-of-work.ts";
import type { PasswordHasher } from "../ports/password-hasher.ts";
import type { SecurityEventLog, SignInFailureReason } from "../ports/security-event-log.ts";
import type { ClientInfo, SessionTokens, StartSession } from "./start-session.ts";

export interface SignInWithPasswordInput {
  email: string;
  password: string;
  client: ClientInfo;
}

/** What the lookup copies out of its unit of work. */
interface Snapshot {
  readonly userId: string;
  readonly passwordHash: string | null;
  readonly locked: boolean;
}

type Outcome =
  | { readonly ok: true; readonly user: User; readonly session: SessionTokens }
  | {
      readonly ok: false;
      readonly userId: string;
      readonly reason: SignInFailureReason;
      readonly lockedUntil?: Date | null;
    };

function invalidCredentials(): DomainError {
  return new DomainError("VF_INVALID_CREDENTIALS", "email or password is wrong");
}

/**
 * Signs in with email and password.
 *
 * Every failure (unknown email, Google-only account, locked account, wrong password) gives the
 * same VF_INVALID_CREDENTIALS error after exactly one Argon2id check, so neither the answer nor
 * its timing tells an attacker whether an account exists or is locked. The real reason goes to
 * the security event log only.
 */
export class SignInWithPassword {
  readonly #db: IdentityUnitOfWork;
  readonly #hasher: PasswordHasher;
  readonly #clock: Clock;
  readonly #startSession: StartSession;
  readonly #events: SecurityEventLog;

  constructor(deps: {
    db: IdentityUnitOfWork;
    hasher: PasswordHasher;
    clock: Clock;
    startSession: StartSession;
    events: SecurityEventLog;
  }) {
    this.#db = deps.db;
    this.#hasher = deps.hasher;
    this.#clock = deps.clock;
    this.#startSession = deps.startSession;
    this.#events = deps.events;
  }

  async execute(input: SignInWithPasswordInput): Promise<{ user: User; session: SessionTokens }> {
    // Checked before any hashing. The 128-character cap also stops a huge password from being
    // sent to Argon2id to waste CPU.
    const email = Email.create(input.email);
    const password = PlainPassword.create(input.password);
    const now = this.#clock.now();

    // Argon2id is slow on purpose, so it never runs inside a unit of work: a unit of work holds
    // a database connection (and a row lock), and a flood of sign-ins would otherwise hold the
    // whole pool and stop every other request (review finding, 5 Dec 2026). So: a short lookup,
    // the password check with no connection held, then a short unit of work to record it.

    // 1. Look up the account.
    const found = await this.#db.run(null, async (stores): Promise<Snapshot | null> => {
      const user = await stores.users.findForLogin(email);
      if (user === null) {
        return null;
      }
      return { userId: user.id, passwordHash: user.passwordHash, locked: user.isLocked(now) };
    });

    if (found === null) {
      return this.#refuse(password, null, "unknown_email");
    }
    const passwordHash = found.passwordHash;
    if (passwordHash === null) {
      return this.#refuse(password, found.userId, "no_password");
    }
    // While locked, the password is not even checked: a right guess must look the same as a
    // wrong one, and the attempt does not extend the lock.
    if (found.locked) {
      return this.#refuse(password, found.userId, "locked");
    }

    // 2. Check the password, holding no connection.
    const matches = await this.#hasher.verify(passwordHash, password);
    const upgradedHash =
      matches && this.#hasher.needsRehash(passwordHash) ? await this.#hasher.hash(password) : null;

    // 3. Record the result. The user is read again under its row lock, so parallel attempts
    // on one account are each counted, and a change made meanwhile is seen.
    const outcome = await this.#db.run(found.userId, async (stores): Promise<Outcome> => {
      const user = await stores.users.findById(found.userId);
      if (user?.passwordHash !== passwordHash) {
        // The password changed (or the account went) during the check: the result is about
        // an old password, so refuse, without counting it against the user.
        return { ok: false, reason: "changed_during_check", userId: found.userId };
      }
      if (user.isLocked(now)) {
        // Another attempt locked the account during the check: refuse even a right password.
        return { ok: false, reason: "locked", userId: user.id };
      }

      if (!matches) {
        user.recordFailedLogin(now);
        await stores.users.update(user);
        return {
          ok: false,
          reason: "wrong_password",
          userId: user.id,
          lockedUntil: user.lockedUntil,
        };
      }

      user.recordSuccessfulLogin(now);
      if (upgradedHash !== null) {
        user.upgradePasswordHash(upgradedHash, now);
      }
      await stores.users.update(user);
      const session = await this.#startSession.start(stores.refreshTokens, {
        userId: user.id,
        now,
        client: input.client,
      });
      return { ok: true, user, session };
    });

    if (outcome.ok) {
      return { user: outcome.user, session: outcome.session };
    }
    // Logged and thrown only after the unit of work has committed: throwing inside it would
    // roll back the failed-login count, and an attacker would never be locked out.
    this.#events.signInFailed({ userId: outcome.userId, reason: outcome.reason });
    if (outcome.lockedUntil !== undefined && outcome.lockedUntil !== null) {
      this.#events.accountLocked({ userId: outcome.userId, lockedUntil: outcome.lockedUntil });
    }
    throw invalidCredentials();
  }

  /** A refusal that still costs one Argon2id check, so it takes as long as a wrong password. */
  async #refuse(
    password: PlainPassword,
    userId: string | null,
    reason: SignInFailureReason,
  ): Promise<never> {
    await this.#hasher.verifyAgainstDummy(password);
    this.#events.signInFailed({ userId, reason });
    throw invalidCredentials();
  }
}
