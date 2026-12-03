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

type Outcome =
  | { readonly ok: true; readonly user: User; readonly session: SessionTokens }
  | { readonly ok: false };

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

    // One unit of work. Loading the user locks its row, so parallel attempts on one account run
    // one at a time and every failure is counted (see UserStore).
    const outcome = await this.#db.run(null, async (stores): Promise<Outcome> => {
      const user = await stores.users.findForLogin(email);

      if (user === null) {
        return this.#refuse(password, null, "unknown_email");
      }
      const passwordHash = user.passwordHash;
      if (passwordHash === null) {
        return this.#refuse(password, user.id, "no_password");
      }
      // While locked, the password is not even checked: a right guess must look the same as a
      // wrong one, and the attempt does not extend the lock.
      if (user.isLocked(now)) {
        return this.#refuse(password, user.id, "locked");
      }

      if (!(await this.#hasher.verify(passwordHash, password))) {
        user.recordFailedLogin(now);
        await stores.users.update(user);
        this.#events.signInFailed({ userId: user.id, reason: "wrong_password" });
        const lockedUntil = user.lockedUntil;
        if (lockedUntil !== null) {
          this.#events.accountLocked({ userId: user.id, lockedUntil });
        }
        return { ok: false };
      }

      user.recordSuccessfulLogin(now);
      if (this.#hasher.needsRehash(passwordHash)) {
        user.upgradePasswordHash(await this.#hasher.hash(password), now);
      }
      await stores.users.update(user);

      const session = await this.#startSession.start(stores.refreshTokens, {
        userId: user.id,
        now,
        client: input.client,
      });
      return { ok: true, user, session };
    });

    // Thrown only after the unit of work has finished: throwing inside it would roll back the
    // failed-login count, and an attacker would never be locked out.
    if (!outcome.ok) {
      throw new DomainError("VF_INVALID_CREDENTIALS", "email or password is wrong");
    }
    return { user: outcome.user, session: outcome.session };
  }

  /** A refusal that still costs one Argon2id check, so it takes as long as a wrong password. */
  async #refuse(
    password: PlainPassword,
    userId: string | null,
    reason: SignInFailureReason,
  ): Promise<Outcome> {
    await this.#hasher.verifyAgainstDummy(password);
    this.#events.signInFailed({ userId, reason });
    return { ok: false };
  }
}
