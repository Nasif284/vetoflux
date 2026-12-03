import { DomainError } from "@vetoflux/errors";
import type { DisplayName } from "./display-name.ts";
import type { Email } from "./email.ts";
import { LOCKOUT_POLICY, type LockoutPolicy } from "./lockout-policy.ts";
import { requireInternal } from "./validation-error.ts";

/** Everything a store needs to save a user, or gives back to rebuild one. */
export interface UserState {
  id: string;
  email: Email;
  displayName: DisplayName;
  /** Argon2id encoded string. Null only for a user who signs in through an external login. */
  passwordHash: string | null;
  hasExternalLogin: boolean;
  emailVerifiedAt: Date | null;
  securityStamp: string;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** Optimistic-concurrency version. The store bumps it on save; the entity never does. */
  version: number;
}

export interface RegisterInput {
  id: string;
  email: Email;
  displayName: DisplayName;
  passwordHash: string;
  securityStamp: string;
  now: Date;
}

/**
 * A person who can sign in to the Control Plane.
 *
 * Dates are copied on the way in and out, because a Date can be changed in place: without
 * copies, a caller holding a reference could move `lockedUntil` and unlock an account.
 */
export class User {
  readonly #state: UserState;

  private constructor(state: UserState) {
    this.#state = state;
  }

  /** A new user signing up with email and password. */
  static register(input: RegisterInput): User {
    // These come from our own code (id generator, hasher, token factory), not from the user,
    // so an empty value is a bug: report it as internal, not as a validation error.
    requireInternal(input.id !== "", "user id must not be empty");
    requireInternal(input.passwordHash !== "", "password hash must not be empty");
    requireInternal(input.securityStamp !== "", "security stamp must not be empty");

    return new User({
      id: input.id,
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      hasExternalLogin: false,
      emailVerifiedAt: null,
      securityStamp: input.securityStamp,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date(input.now),
      updatedAt: new Date(input.now),
      version: 0,
    });
  }

  /**
   * Rebuilds a user from a stored row. A row that breaks an invariant is refused (fail
   * closed): signing in against corrupt data is worse than a 500.
   */
  static restore(state: UserState): User {
    requireInternal(
      state.passwordHash !== null || state.hasExternalLogin,
      "a user without a password must have an external login",
    );
    requireInternal(
      Number.isInteger(state.failedLoginCount) && state.failedLoginCount >= 0,
      "failed login count must be a whole number, 0 or more",
    );

    return new User({
      ...state,
      emailVerifiedAt: copyOrNull(state.emailVerifiedAt),
      lockedUntil: copyOrNull(state.lockedUntil),
      lastLoginAt: copyOrNull(state.lastLoginAt),
      createdAt: new Date(state.createdAt),
      updatedAt: new Date(state.updatedAt),
    });
  }

  get id(): string {
    return this.#state.id;
  }
  get email(): Email {
    return this.#state.email;
  }
  get displayName(): DisplayName {
    return this.#state.displayName;
  }
  get passwordHash(): string | null {
    return this.#state.passwordHash;
  }
  get hasExternalLogin(): boolean {
    return this.#state.hasExternalLogin;
  }
  get emailVerifiedAt(): Date | null {
    return copyOrNull(this.#state.emailVerifiedAt);
  }
  get securityStamp(): string {
    return this.#state.securityStamp;
  }
  get failedLoginCount(): number {
    return this.#state.failedLoginCount;
  }
  get lockedUntil(): Date | null {
    return copyOrNull(this.#state.lockedUntil);
  }
  get lastLoginAt(): Date | null {
    return copyOrNull(this.#state.lastLoginAt);
  }
  get createdAt(): Date {
    return new Date(this.#state.createdAt);
  }
  get updatedAt(): Date {
    return new Date(this.#state.updatedAt);
  }
  get version(): number {
    return this.#state.version;
  }

  /** Locked until `lockedUntil`; the lock ends at that exact instant. */
  isLocked(now: Date): boolean {
    const until = this.#state.lockedUntil;
    return until !== null && now.getTime() < until.getTime();
  }

  /**
   * Counts a wrong password. Reaching the limit locks the account for `policy.lockoutMs`.
   *
   * While locked, nothing changes: otherwise an attacker could keep a victim locked out
   * forever just by sending wrong passwords. The counter resets only on a successful sign-in
   * (spec Q9), so once a lock ends, one more failure locks the account again.
   */
  recordFailedLogin(now: Date, policy: LockoutPolicy = LOCKOUT_POLICY): void {
    if (this.isLocked(now)) {
      return;
    }

    this.#state.failedLoginCount += 1;
    if (this.#state.failedLoginCount >= policy.maxFailedLogins) {
      this.#state.lockedUntil = new Date(now.getTime() + policy.lockoutMs);
    }
    this.#state.updatedAt = new Date(now);
  }

  recordSuccessfulLogin(now: Date): void {
    this.#state.failedLoginCount = 0;
    this.#state.lockedUntil = null;
    this.#state.lastLoginAt = new Date(now);
    this.#state.updatedAt = new Date(now);
  }

  /**
   * Swaps in a new hash of the SAME password, made with stronger parameters (rehash on
   * sign-in). Not a password change, so the security stamp stays and sessions live on.
   */
  upgradePasswordHash(newHash: string, now: Date): void {
    // Only an existing password can be rehashed: this must never give a Google-only account a
    // password it did not have.
    requireInternal(this.#state.passwordHash !== null, "user has no password to rehash");
    requireInternal(newHash !== "", "password hash must not be empty");
    this.#state.passwordHash = newHash;
    this.#state.updatedAt = new Date(now);
  }

  markEmailVerified(now: Date): void {
    if (this.#state.emailVerifiedAt !== null) {
      throw new DomainError("VF_ALREADY_VERIFIED", "email is already verified");
    }
    this.#state.emailVerifiedAt = new Date(now);
    this.#state.updatedAt = new Date(now);
  }
}

function copyOrNull(date: Date | null): Date | null {
  return date === null ? null : new Date(date);
}
