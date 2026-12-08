import { DomainError } from "@vetoflux/errors";
import type { LockoutPolicy } from "../services/lockout-policy.ts";
import type { DisplayName } from "../value-objects/display-name.value-object.ts";
import type { EmailAddress } from "../value-objects/email-address.value-object.ts";
import type { PasswordHash } from "../value-objects/password-hash.value-object.ts";
import type { UserId } from "../value-objects/user-id.value-object.ts";

interface UserState {
  id: UserId;
  email: EmailAddress;
  displayName: DisplayName;
  passwordHash: PasswordHash | null;
  securityStamp: string;
  emailVerifiedAt: Date | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  version: number;
}

export interface RegisterWithPasswordInput {
  id: UserId;
  email: EmailAddress;
  displayName: DisplayName;
  passwordHash: PasswordHash;
  securityStamp: string;
  now: Date;
}

export type RegisterFromGoogleInput = Omit<RegisterWithPasswordInput, "passwordHash">;

/** Every stored field, for loading a user back from storage. */
export type RestoreUserInput = UserState;

export interface TakeOverByVerifiedGoogleInput {
  newSecurityStamp: string;
  now: Date;
}

// Dates are mutable objects, so they are copied on the way in and out to keep the state private.
function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class User {
  readonly #state: UserState;

  private constructor(state: UserState) {
    this.#state = state;
  }

  static registerWithPassword(input: RegisterWithPasswordInput): User {
    return new User({
      id: input.id,
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      securityStamp: input.securityStamp,
      emailVerifiedAt: null,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: copyDate(input.now),
      version: 1,
    });
  }

  // Google has said the email is verified, so the user starts verified and without a password.
  static registerFromGoogle(input: RegisterFromGoogleInput): User {
    return new User({
      id: input.id,
      email: input.email,
      displayName: input.displayName,
      passwordHash: null,
      securityStamp: input.securityStamp,
      emailVerifiedAt: copyDate(input.now),
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: copyDate(input.now),
      version: 1,
    });
  }

  // Loads a stored user as it is: rules apply when it was created or changed, not when it is read.
  static restore(input: RestoreUserInput): User {
    return new User({
      ...input,
      emailVerifiedAt: copyDate(input.emailVerifiedAt),
      lockedUntil: copyDate(input.lockedUntil),
      lastLoginAt: copyDate(input.lastLoginAt),
      createdAt: copyDate(input.createdAt),
    });
  }

  get id(): UserId {
    return this.#state.id;
  }

  get email(): EmailAddress {
    return this.#state.email;
  }

  get displayName(): DisplayName {
    return this.#state.displayName;
  }

  get passwordHash(): PasswordHash | null {
    return this.#state.passwordHash;
  }

  get securityStamp(): string {
    return this.#state.securityStamp;
  }

  get emailVerifiedAt(): Date | null {
    return copyDate(this.#state.emailVerifiedAt);
  }

  get isEmailVerified(): boolean {
    return this.#state.emailVerifiedAt !== null;
  }

  get failedLoginCount(): number {
    return this.#state.failedLoginCount;
  }

  get lockedUntil(): Date | null {
    return copyDate(this.#state.lockedUntil);
  }

  get lastLoginAt(): Date | null {
    return copyDate(this.#state.lastLoginAt);
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  get version(): number {
    return this.#state.version;
  }

  isLocked(now: Date): boolean {
    const { lockedUntil } = this.#state;
    return lockedUntil !== null && now.getTime() < lockedUntil.getTime();
  }

  canUsePassword(): boolean {
    return this.#state.passwordHash !== null;
  }

  recordFailedLogin(now: Date, policy: LockoutPolicy): void {
    // Security: a failure during the lock does not extend it, so guessing cannot keep a victim
    // locked out longer than one lock period at a time.
    if (this.isLocked(now)) {
      return;
    }
    if (this.#state.lockedUntil !== null) {
      this.#state.failedLoginCount = 0;
      this.#state.lockedUntil = null;
    }
    this.#state.failedLoginCount += 1;
    if (policy.shouldLock(this.#state.failedLoginCount)) {
      this.#state.lockedUntil = policy.lockedUntil(now);
    }
  }

  recordSuccessfulLogin(now: Date): void {
    this.#state.failedLoginCount = 0;
    this.#state.lockedUntil = null;
    this.#state.lastLoginAt = copyDate(now);
  }

  // Same password, newer Argon2 cost, so the security stamp stays and sessions survive.
  upgradePasswordHash(newHash: PasswordHash): void {
    if (this.#state.passwordHash === null) {
      // Security: a rehash replaces a password; it must never add one to a Google-only account.
      throw new DomainError("VF_INTERNAL", "Only a user with a password can have it rehashed.");
    }
    this.#state.passwordHash = newHash;
  }

  markEmailVerified(now: Date): void {
    if (this.#state.emailVerifiedAt === null) {
      this.#state.emailVerifiedAt = copyDate(now);
    }
  }

  // Security: an unverified password may have been set by someone who registered the owner's
  // email first, so the verified Google owner takes the account and that password is removed.
  // See docs/specs/s4-sign-in.md §12 Q8.
  takeOverByVerifiedGoogle(input: TakeOverByVerifiedGoogleInput): void {
    if (this.isEmailVerified) {
      // Security: a verified account is linked, never taken over; reaching here is a bug that
      // would delete the real owner's password.
      throw new DomainError("VF_INTERNAL", "A verified account cannot be taken over.");
    }
    if (input.newSecurityStamp === this.#state.securityStamp) {
      // Security: the stamp must change so sessions made with the old password stop working.
      throw new DomainError("VF_INTERNAL", "Takeover needs a new security stamp.");
    }
    this.#state.emailVerifiedAt = copyDate(input.now);
    this.#state.passwordHash = null;
    this.#state.securityStamp = input.newSecurityStamp;
    this.#state.failedLoginCount = 0;
    this.#state.lockedUntil = null;
  }
}
