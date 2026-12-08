import { DomainError } from "@vetoflux/errors";
import type { User } from "../../domain/entities/user.entity.ts";
import type { LockoutPolicy } from "../../domain/services/lockout-policy.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import type { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { PasswordHasher } from "../ports/services/password-hasher.port.ts";
import type { IssueSession, IssuedSession } from "./issue-session.use-case.ts";

export interface SignInWithPasswordInput {
  email: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
}

export interface SignInWithPasswordResult {
  userId: UserId;
  /** The user as this sign-in saved it; the controller shows it in the response. */
  user: User;
  session: IssuedSession;
}

type Outcome =
  | { kind: "signed_in"; user: User; session: IssuedSession }
  | { kind: "refused"; code: "VF_INVALID_CREDENTIALS" | "VF_ACCOUNT_LOCKED" };

const INVALID_CREDENTIALS = { kind: "refused", code: "VF_INVALID_CREDENTIALS" } as const;

function refusal(code: "VF_INVALID_CREDENTIALS" | "VF_ACCOUNT_LOCKED"): DomainError {
  return code === "VF_ACCOUNT_LOCKED"
    ? new DomainError("VF_ACCOUNT_LOCKED", "Too many failed sign-ins. Try again later.")
    : // Security: one message for an unknown email, a Google-only account and a wrong password.
      new DomainError("VF_INVALID_CREDENTIALS", "The email or password is wrong.");
}

export class SignInWithPassword {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #passwords: PasswordHasher;
  readonly #clock: Clock;
  readonly #lockout: LockoutPolicy;
  readonly #issueSession: IssueSession;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    passwords: PasswordHasher;
    clock: Clock;
    lockout: LockoutPolicy;
    issueSession: IssueSession;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#passwords = deps.passwords;
    this.#clock = deps.clock;
    this.#lockout = deps.lockout;
    this.#issueSession = deps.issueSession;
  }

  async execute(input: SignInWithPasswordInput): Promise<SignInWithPasswordResult> {
    const email = EmailAddress.create(input.email);
    // Security: validated first, so an oversized password never reaches Argon2.
    const password = PlainPassword.create(input.password);

    const userId = await this.#lookup.findUserIdByEmail(email);
    if (userId === null) {
      // Security: same Argon2 cost as a real account, so timing does not reveal which emails exist.
      await this.#passwords.verifyDummy(password);
      throw refusal("VF_INVALID_CREDENTIALS");
    }

    // A refusal is returned, not thrown, inside the transaction: a counted failure must be
    // committed, and a throw would roll it back. See docs/specs/s4-sign-in.md §4.
    const outcome = await this.#transaction.asUser(userId, (repositories) =>
      this.#attempt(userId, password, input, repositories),
    );
    if (outcome.kind === "refused") {
      throw refusal(outcome.code);
    }
    return { userId, user: outcome.user, session: outcome.session };
  }

  async #attempt(
    userId: UserId,
    password: PlainPassword,
    input: SignInWithPasswordInput,
    repositories: IdentityRepositories,
  ): Promise<Outcome> {
    const now = this.#clock.now();
    const user = await repositories.users.findById(userId);
    if (user === null) {
      await this.#passwords.verifyDummy(password);
      return INVALID_CREDENTIALS;
    }
    if (user.isLocked(now)) {
      // Security: the lock is checked before the password and the real hash is never checked
      // while locked, so guessing during a lock learns nothing (spec §12 Q11).
      await this.#passwords.verifyDummy(password);
      return { kind: "refused", code: "VF_ACCOUNT_LOCKED" };
    }
    if (user.passwordHash === null) {
      await this.#passwords.verifyDummy(password);
      return INVALID_CREDENTIALS;
    }

    const check = await this.#passwords.verify(user.passwordHash, password);
    if (!check.valid) {
      user.recordFailedLogin(now, this.#lockout);
      await repositories.users.save(user);
      return INVALID_CREDENTIALS;
    }

    user.recordSuccessfulLogin(now);
    if (check.needsRehash) {
      user.upgradePasswordHash(await this.#passwords.hash(password));
    }
    await repositories.users.save(user);
    const session = await this.#issueSession.execute({
      userId,
      emailVerified: user.isEmailVerified,
      ip: input.ip,
      userAgent: input.userAgent,
      repositories,
    });
    return { kind: "signed_in", user, session };
  }
}
