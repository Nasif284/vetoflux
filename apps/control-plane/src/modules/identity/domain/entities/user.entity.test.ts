import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { LockoutPolicy } from "../services/lockout-policy.ts";
import { DisplayName } from "../value-objects/display-name.value-object.ts";
import { EmailAddress } from "../value-objects/email-address.value-object.ts";
import { PasswordHash } from "../value-objects/password-hash.value-object.ts";
import { UserId } from "../value-objects/user-id.value-object.ts";
import { User } from "./user.entity.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectInternalError(fn: () => unknown): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe("VF_INTERNAL");
}

const T0 = new Date("2026-12-08T10:00:00Z");
const STAMP = "stamp-1";
const policy = new LockoutPolicy();

function minutesAfter(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

function baseInput() {
  return {
    id: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    email: EmailAddress.create("ada@example.com"),
    displayName: DisplayName.create("Ada Lovelace"),
    securityStamp: STAMP,
    now: T0,
  };
}

function passwordUser(): User {
  return User.registerWithPassword({
    ...baseInput(),
    passwordHash: PasswordHash.create("$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g"),
  });
}

function googleUser(): User {
  return User.registerFromGoogle(baseInput());
}

function failTimes(user: User, times: number, now: Date): void {
  for (let i = 0; i < times; i += 1) {
    user.recordFailedLogin(now, policy);
  }
}

describe("User", () => {
  it("registers with a password as unverified, unlocked and never logged in", () => {
    const user = passwordUser();
    expect(user.id.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(user.email.value).toBe("ada@example.com");
    expect(user.displayName.value).toBe("Ada Lovelace");
    expect(user.passwordHash).not.toBeNull();
    expect(user.securityStamp).toBe(STAMP);
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.isEmailVerified).toBe(false);
    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeNull();
    expect(user.lastLoginAt).toBeNull();
    expect(user.createdAt.toISOString()).toBe(T0.toISOString());
    expect(user.version).toBe(1);
  });

  it("User created from Google is verified and has no password", () => {
    const user = googleUser();
    expect(user.emailVerifiedAt?.toISOString()).toBe(T0.toISOString());
    expect(user.isEmailVerified).toBe(true);
    expect(user.passwordHash).toBeNull();
    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeNull();
    expect(user.lastLoginAt).toBeNull();
    expect(user.createdAt.toISOString()).toBe(T0.toISOString());
    expect(user.version).toBe(1);
  });

  it("canUsePassword is true for a password user and false for a Google user", () => {
    expect(passwordUser().canUsePassword()).toBe(true);
    expect(googleUser().canUsePassword()).toBe(false);
  });

  it("User locks on the 5th failed login, not the 4th", () => {
    const user = passwordUser();
    failTimes(user, 4, T0);
    expect(user.failedLoginCount).toBe(4);
    expect(user.lockedUntil).toBeNull();
    expect(user.isLocked(T0)).toBe(false);

    user.recordFailedLogin(T0, policy);
    expect(user.failedLoginCount).toBe(5);
    expect(user.lockedUntil?.toISOString()).toBe("2026-12-08T10:15:00.000Z");
    expect(user.isLocked(T0)).toBe(true);
  });

  it("User stays locked until locked_until passes", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    expect(user.isLocked(minutesAfter(T0, 14))).toBe(true);
    expect(user.isLocked(new Date(minutesAfter(T0, 15).getTime() - 1))).toBe(true);
    expect(user.isLocked(minutesAfter(T0, 16))).toBe(false);
  });

  it("User is unlocked at exactly locked_until", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    expect(user.isLocked(minutesAfter(T0, 15))).toBe(false);
  });

  it("a user who never failed is not locked", () => {
    expect(passwordUser().isLocked(T0)).toBe(false);
  });

  it("User lock does not slide while locked", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    const lockedUntil = user.lockedUntil?.toISOString();

    user.recordFailedLogin(minutesAfter(T0, 10), policy);

    expect(user.failedLoginCount).toBe(5);
    expect(user.lockedUntil?.toISOString()).toBe(lockedUntil);
  });

  it("User gets fresh tries after a lock expires", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    const later = minutesAfter(T0, 20);

    user.recordFailedLogin(later, policy);

    expect(user.failedLoginCount).toBe(1);
    expect(user.lockedUntil).toBeNull();
    expect(user.isLocked(later)).toBe(false);
  });

  it("User gets fresh tries when the first failure lands exactly at locked_until", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);

    user.recordFailedLogin(minutesAfter(T0, 15), policy);

    expect(user.failedLoginCount).toBe(1);
    expect(user.lockedUntil).toBeNull();
  });

  it("User locks again after 5 more failures following an expired lock", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    const later = minutesAfter(T0, 20);

    failTimes(user, 4, later);
    expect(user.isLocked(later)).toBe(false);
    user.recordFailedLogin(later, policy);

    expect(user.failedLoginCount).toBe(5);
    expect(user.lockedUntil?.toISOString()).toBe(minutesAfter(later, 15).toISOString());
  });

  it("User uses the policy it is given", () => {
    const user = passwordUser();
    const strict = new LockoutPolicy({ maxFailures: 2, lockMinutes: 30 });
    user.recordFailedLogin(T0, strict);
    user.recordFailedLogin(T0, strict);
    expect(user.lockedUntil?.toISOString()).toBe("2026-12-08T10:30:00.000Z");
  });

  it("User success resets the failure count and the lock", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    const later = minutesAfter(T0, 20);

    user.recordSuccessfulLogin(later);

    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeNull();
    expect(user.lastLoginAt?.toISOString()).toBe(later.toISOString());
  });

  it("User success after a few failures restarts the count", () => {
    const user = passwordUser();
    failTimes(user, 3, T0);
    user.recordSuccessfulLogin(T0);
    failTimes(user, 4, T0);
    expect(user.failedLoginCount).toBe(4);
    expect(user.lockedUntil).toBeNull();
  });

  it("markEmailVerified sets the time on an unverified user", () => {
    const user = passwordUser();
    const later = minutesAfter(T0, 5);
    user.markEmailVerified(later);
    expect(user.isEmailVerified).toBe(true);
    expect(user.emailVerifiedAt?.toISOString()).toBe(later.toISOString());
  });

  it("markEmailVerified keeps the first verification time", () => {
    const user = passwordUser();
    const first = minutesAfter(T0, 5);
    user.markEmailVerified(first);
    user.markEmailVerified(minutesAfter(T0, 60));
    expect(user.emailVerifiedAt?.toISOString()).toBe(first.toISOString());
  });

  it("User takeover by verified Google removes the password and changes the security stamp", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    const later = minutesAfter(T0, 5);

    user.takeOverByVerifiedGoogle({ newSecurityStamp: "stamp-2", now: later });

    expect(user.passwordHash).toBeNull();
    expect(user.canUsePassword()).toBe(false);
    expect(user.securityStamp).toBe("stamp-2");
    expect(user.isEmailVerified).toBe(true);
    expect(user.emailVerifiedAt?.toISOString()).toBe(later.toISOString());
    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeNull();
  });

  it("User takeover refuses an already verified user and changes nothing", () => {
    const user = passwordUser();
    user.markEmailVerified(T0);
    failTimes(user, 2, T0);

    expectInternalError(() => {
      user.takeOverByVerifiedGoogle({ newSecurityStamp: "stamp-2", now: minutesAfter(T0, 5) });
    });

    expect(user.passwordHash).not.toBeNull();
    expect(user.securityStamp).toBe(STAMP);
    expect(user.emailVerifiedAt?.toISOString()).toBe(T0.toISOString());
    expect(user.failedLoginCount).toBe(2);
  });

  it("User takeover refuses a Google-created user, who is already verified", () => {
    const user = googleUser();
    expectInternalError(() => {
      user.takeOverByVerifiedGoogle({ newSecurityStamp: "stamp-2", now: minutesAfter(T0, 5) });
    });
    expect(user.securityStamp).toBe(STAMP);
  });

  it("User takeover refuses the same security stamp and changes nothing", () => {
    const user = passwordUser();
    failTimes(user, 2, T0);

    expectInternalError(() => {
      user.takeOverByVerifiedGoogle({ newSecurityStamp: STAMP, now: minutesAfter(T0, 5) });
    });

    expect(user.passwordHash).not.toBeNull();
    expect(user.securityStamp).toBe(STAMP);
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.failedLoginCount).toBe(2);
  });

  it("User date getters return copies that callers cannot use to change state", () => {
    const user = passwordUser();
    failTimes(user, 5, T0);
    user.recordSuccessfulLogin(minutesAfter(T0, 20));
    failTimes(user, 5, minutesAfter(T0, 21));
    user.markEmailVerified(T0);

    const created = user.createdAt;
    const lockedUntil = user.lockedUntil;
    const lastLogin = user.lastLoginAt;
    const verified = user.emailVerifiedAt;
    const expected = {
      created: user.createdAt.getTime(),
      locked: user.lockedUntil?.getTime(),
      lastLogin: user.lastLoginAt?.getTime(),
      verified: user.emailVerifiedAt?.getTime(),
    };

    created.setFullYear(1999);
    lockedUntil?.setFullYear(1999);
    lastLogin?.setFullYear(1999);
    verified?.setFullYear(1999);

    expect(user.createdAt.getTime()).toBe(expected.created);
    expect(user.lockedUntil?.getTime()).toBe(expected.locked);
    expect(user.lastLoginAt?.getTime()).toBe(expected.lastLogin);
    expect(user.emailVerifiedAt?.getTime()).toBe(expected.verified);
  });

  it("User does not keep a reference to the date it was created with", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    const user = User.registerFromGoogle({ ...baseInput(), now });
    now.setFullYear(1999);
    expect(user.createdAt.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(user.emailVerifiedAt?.toISOString()).toBe("2026-12-08T10:00:00.000Z");
  });

  it("User.restore keeps every stored field", () => {
    const lockedUntil = minutesAfter(T0, 15);
    const lastLoginAt = minutesAfter(T0, -60);
    const verifiedAt = minutesAfter(T0, -120);
    const createdAt = minutesAfter(T0, -240);
    const input = {
      id: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91"),
      email: EmailAddress.create("grace@example.com"),
      displayName: DisplayName.create("Grace Hopper"),
      passwordHash: PasswordHash.create("$argon2id$restored$hash"),
      securityStamp: "stamp-restored",
      emailVerifiedAt: verifiedAt,
      failedLoginCount: 5,
      lockedUntil,
      lastLoginAt,
      createdAt,
      version: 7,
    };

    const user = User.restore(input);

    expect(user.id.equals(input.id)).toBe(true);
    expect(user.email.value).toBe("grace@example.com");
    expect(user.displayName.value).toBe("Grace Hopper");
    expect(user.passwordHash?.value).toBe("$argon2id$restored$hash");
    expect(user.securityStamp).toBe("stamp-restored");
    expect(user.emailVerifiedAt?.toISOString()).toBe(verifiedAt.toISOString());
    expect(user.isEmailVerified).toBe(true);
    expect(user.failedLoginCount).toBe(5);
    expect(user.lockedUntil?.toISOString()).toBe(lockedUntil.toISOString());
    expect(user.isLocked(T0)).toBe(true);
    expect(user.lastLoginAt?.toISOString()).toBe(lastLoginAt.toISOString());
    expect(user.createdAt.toISOString()).toBe(createdAt.toISOString());
    expect(user.version).toBe(7);
  });

  it("User.restore does not keep references to the dates it is given", () => {
    const input = {
      id: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91"),
      email: EmailAddress.create("grace@example.com"),
      displayName: DisplayName.create("Grace Hopper"),
      passwordHash: PasswordHash.create("$argon2id$restored$hash"),
      securityStamp: "stamp-restored",
      emailVerifiedAt: new Date("2026-12-08T08:00:00Z"),
      failedLoginCount: 5,
      lockedUntil: new Date("2026-12-08T10:15:00Z"),
      lastLoginAt: new Date("2026-12-08T09:00:00Z"),
      createdAt: new Date("2026-12-08T06:00:00Z"),
      version: 3,
    };
    const user = User.restore(input);

    input.emailVerifiedAt.setFullYear(1999);
    input.lockedUntil.setFullYear(1999);
    input.lastLoginAt.setFullYear(1999);
    input.createdAt.setFullYear(1999);

    expect(user.emailVerifiedAt?.toISOString()).toBe("2026-12-08T08:00:00.000Z");
    expect(user.lockedUntil?.toISOString()).toBe("2026-12-08T10:15:00.000Z");
    expect(user.lastLoginAt?.toISOString()).toBe("2026-12-08T09:00:00.000Z");
    expect(user.createdAt.toISOString()).toBe("2026-12-08T06:00:00.000Z");
  });

  it("upgradePasswordHash replaces the hash and keeps the security stamp", () => {
    const user = passwordUser();
    const newHash = PasswordHash.create("$argon2id$v=19$m=65536,t=3,p=4$bmV3c2FsdA$bmV3aGFzaA");

    user.upgradePasswordHash(newHash);

    expect(user.passwordHash?.value).toBe(newHash.value);
    expect(user.securityStamp).toBe(STAMP);
  });

  it("upgradePasswordHash refuses a user without a password and changes nothing", () => {
    const user = googleUser();

    expectInternalError(() => {
      user.upgradePasswordHash(PasswordHash.create("$argon2id$v=19$m=65536,t=3,p=4$bmV3$aGFzaA"));
    });

    expect(user.passwordHash).toBeNull();
    expect(user.canUsePassword()).toBe(false);
  });
});
