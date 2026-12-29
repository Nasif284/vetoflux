import type { LockoutPolicy } from "../services/lockout-policy.ts";
import type { DisplayName } from "../value-objects/display-name.value-object.ts";
import type { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { PasswordHash } from "../value-objects/password-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { IdentityErrors } from "../errors/identity.errors.ts";

interface IUserState {
  id: UserId;
  email: EmailAddress;
  displayName: DisplayName;
  passwordHash: PasswordHash | null;
  securityStamp: string;
  emailVerifiedAt: Date;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  version: number;
}

export interface IRegisterWithPasswordInput {
  id: UserId;
  email: EmailAddress;
  displayName: DisplayName;
  passwordHash: PasswordHash;
  securityStamp: string;
  now: Date;
}

export type RegisterFromGoogleInput = Omit<IRegisterWithPasswordInput, "passwordHash">;

export type RestoreUserInput = IUserState;

export interface IResetPasswordInput {
  passwordHash: PasswordHash;
  securityStamp: string;
}

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class User {
  readonly #state: IUserState;

  private constructor(state: IUserState) {
    this.#state = state;
  }

  static registerWithPassword(input: IRegisterWithPasswordInput): User {
    return new User({
      id: input.id,
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      securityStamp: input.securityStamp,
      emailVerifiedAt: copyDate(input.now),
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: copyDate(input.now),
      version: 1,
    });
  }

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

  get emailVerifiedAt(): Date {
    return copyDate(this.#state.emailVerifiedAt);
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

  upgradePasswordHash(newHash: PasswordHash): void {
    if (this.#state.passwordHash === null) {
      throw IdentityErrors.rehashWithoutPassword();
    }
    this.#state.passwordHash = newHash;
  }

  // Security: a reset proves the mailbox, so earlier failed guesses no longer lock the account.
  resetPassword(input: IResetPasswordInput): void {
    this.#state.passwordHash = input.passwordHash;
    this.#state.securityStamp = input.securityStamp;
    this.#state.failedLoginCount = 0;
    this.#state.lockedUntil = null;
  }

  changeDisplayName(name: DisplayName): boolean {
    if (name.value === this.#state.displayName.value) {
      return false;
    }
    this.#state.displayName = name;
    return true;
  }
}
