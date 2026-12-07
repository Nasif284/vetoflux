import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { DisplayName } from "./display-name.ts";
import { Email } from "./email.ts";
import type { LockoutPolicy } from "./lockout-policy.ts";
import { User, type UserState } from "./user.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const LOCK_MS = 15 * 60 * 1000;

function at(offsetMs: number, base: Date = NOW): Date {
  return new Date(base.getTime() + offsetMs);
}

type RegisterInput = Parameters<typeof User.register>[0];

function registerInput(overrides: Partial<RegisterInput> = {}): RegisterInput {
  return {
    id: "user-1",
    email: Email.create("ada@example.com"),
    displayName: DisplayName.create("Ada"),
    passwordHash: "$argon2id$hash",
    securityStamp: "stamp-1",
    now: new Date(NOW),
    ...overrides,
  };
}

function stateOf(overrides: Partial<UserState> = {}): UserState {
  return {
    id: "user-1",
    email: Email.create("ada@example.com"),
    displayName: DisplayName.create("Ada"),
    passwordHash: "$argon2id$hash",
    hasExternalLogin: false,
    emailVerifiedAt: null,
    securityStamp: "stamp-1",
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    version: 3,
    ...overrides,
  };
}

function restored(overrides: Partial<UserState> = {}): User {
  return User.restore(stateOf(overrides));
}

function expectDomainError(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(code);
    return;
  }
  throw new Error(`expected a DomainError with code ${code}`);
}

/** Records `count` failures one second apart, starting at NOW. Returns the time of the last one. */
function failTimes(user: User, count: number, policy?: LockoutPolicy): Date {
  let last = NOW;
  for (let i = 0; i < count; i += 1) {
    last = at(i * 1000);
    user.recordFailedLogin(last, policy);
  }
  return last;
}

describe("User.register", () => {
  describe("rejects", () => {
    it("rejects an empty password hash as an internal error", () => {
      expectDomainError(() => User.register(registerInput({ passwordHash: "" })), "VF_INTERNAL_ERROR");
    });

    it("rejects an empty security stamp as an internal error", () => {
      expectDomainError(() => User.register(registerInput({ securityStamp: "" })), "VF_INTERNAL_ERROR");
    });

    it("rejects an empty id as an internal error", () => {
      expectDomainError(() => User.register(registerInput({ id: "" })), "VF_INTERNAL_ERROR");
    });
  });

  describe("accepts", () => {
    it("starts with no failed logins, no lock and no login history", () => {
      const user = User.register(registerInput());
      expect(user.failedLoginCount).toBe(0);
      expect(user.lockedUntil).toBeNull();
      expect(user.lastLoginAt).toBeNull();
    });

    it("starts unverified with no external login and version 0", () => {
      const user = User.register(registerInput());
      expect(user.emailVerifiedAt).toBeNull();
      expect(user.hasExternalLogin).toBe(false);
      expect(user.version).toBe(0);
    });

    it("sets createdAt and updatedAt to now", () => {
      const user = User.register(registerInput());
      expect(user.createdAt).toEqual(NOW);
      expect(user.updatedAt).toEqual(NOW);
    });

    it("keeps the given identity fields", () => {
      const input = registerInput();
      const user = User.register(input);
      expect(user.id).toBe("user-1");
      expect(user.email).toBe(input.email);
      expect(user.displayName).toBe(input.displayName);
      expect(user.passwordHash).toBe("$argon2id$hash");
      expect(user.securityStamp).toBe("stamp-1");
    });

    it("is not locked", () => {
      expect(User.register(registerInput()).isLocked(NOW)).toBe(false);
    });
  });
});

describe("User.restore", () => {
  describe("rejects", () => {
    it("rejects a row with no password hash and no external login, failing closed", () => {
      expectDomainError(
        () => User.restore(stateOf({ passwordHash: null, hasExternalLogin: false })),
        "VF_INTERNAL_ERROR",
      );
    });

    it("rejects a negative failed login count", () => {
      expectDomainError(() => User.restore(stateOf({ failedLoginCount: -1 })), "VF_INTERNAL_ERROR");
    });

    it("rejects a failed login count that is not an integer", () => {
      expectDomainError(() => User.restore(stateOf({ failedLoginCount: 1.5 })), "VF_INTERNAL_ERROR");
    });
  });

  describe("accepts", () => {
    it("accepts a null password hash when the user has an external login", () => {
      const user = User.restore(stateOf({ passwordHash: null, hasExternalLogin: true }));
      expect(user.passwordHash).toBeNull();
      expect(user.hasExternalLogin).toBe(true);
    });

    it("round-trips every field", () => {
      const state = stateOf({
        emailVerifiedAt: new Date("2026-12-02T08:00:00.000Z"),
        failedLoginCount: 4,
        lockedUntil: new Date("2026-12-03T11:00:00.000Z"),
        lastLoginAt: new Date("2026-12-02T09:00:00.000Z"),
        version: 7,
      });
      const user = User.restore(state);
      expect(user.id).toBe(state.id);
      expect(user.email).toBe(state.email);
      expect(user.displayName).toBe(state.displayName);
      expect(user.passwordHash).toBe(state.passwordHash);
      expect(user.hasExternalLogin).toBe(state.hasExternalLogin);
      expect(user.emailVerifiedAt).toEqual(state.emailVerifiedAt);
      expect(user.securityStamp).toBe(state.securityStamp);
      expect(user.failedLoginCount).toBe(4);
      expect(user.lockedUntil).toEqual(state.lockedUntil);
      expect(user.lastLoginAt).toEqual(state.lastLoginAt);
      expect(user.createdAt).toEqual(state.createdAt);
      expect(user.updatedAt).toEqual(state.updatedAt);
      expect(user.version).toBe(7);
    });
  });
});

describe("User.isLocked", () => {
  it("is false when lockedUntil is null", () => {
    expect(restored({ lockedUntil: null }).isLocked(NOW)).toBe(false);
  });

  it("is true one millisecond before lockedUntil", () => {
    const user = restored({ lockedUntil: NOW });
    expect(user.isLocked(at(-1))).toBe(true);
  });

  it("is false exactly at lockedUntil because the lock ends at that instant", () => {
    const user = restored({ lockedUntil: NOW });
    expect(user.isLocked(NOW)).toBe(false);
  });

  it("is false after lockedUntil", () => {
    const user = restored({ lockedUntil: NOW });
    expect(user.isLocked(at(1))).toBe(false);
  });
});

describe("User.recordFailedLogin", () => {
  it("counts 4 failures without locking", () => {
    const user = restored();
    const last = failTimes(user, 4);
    expect(user.failedLoginCount).toBe(4);
    expect(user.lockedUntil).toBeNull();
    expect(user.isLocked(last)).toBe(false);
  });

  it("locks for 15 minutes on the 5th failure", () => {
    const user = restored();
    const last = failTimes(user, 5);
    expect(user.failedLoginCount).toBe(5);
    expect(user.lockedUntil).toEqual(at(LOCK_MS, last));
    expect(user.isLocked(last)).toBe(true);
  });

  it("uses a custom policy when one is given", () => {
    const policy: LockoutPolicy = { maxFailedLogins: 2, lockoutMs: 1000 };
    const user = restored();
    user.recordFailedLogin(NOW, policy);
    expect(user.isLocked(NOW)).toBe(false);
    const second = at(10);
    user.recordFailedLogin(second, policy);
    expect(user.lockedUntil).toEqual(at(1000, second));
    expect(user.isLocked(second)).toBe(true);
  });

  it("changes nothing while locked, so hammering cannot extend the lock", () => {
    const user = restored();
    const last = failTimes(user, 5);
    const lockedUntil = user.lockedUntil;
    const updatedAt = user.updatedAt;

    user.recordFailedLogin(at(60_000, last));

    expect(user.failedLoginCount).toBe(5);
    expect(user.lockedUntil).toEqual(lockedUntil);
    expect(user.updatedAt).toEqual(updatedAt);
  });

  it("keeps the count after the lock expires and locks again on the next single failure", () => {
    const user = restored();
    const last = failTimes(user, 5);
    const expiry = at(LOCK_MS, last);
    expect(user.isLocked(expiry)).toBe(false);
    expect(user.failedLoginCount).toBe(5);

    const retry = at(5000, expiry);
    user.recordFailedLogin(retry);

    expect(user.failedLoginCount).toBe(6);
    expect(user.lockedUntil).toEqual(at(LOCK_MS, retry));
    expect(user.isLocked(retry)).toBe(true);
  });

  it("sets updatedAt to now when it changes state", () => {
    const user = restored();
    user.recordFailedLogin(NOW);
    expect(user.updatedAt).toEqual(NOW);
  });

  it("does not change version", () => {
    const user = restored({ version: 3 });
    failTimes(user, 5);
    expect(user.version).toBe(3);
  });
});

describe("User.recordSuccessfulLogin", () => {
  it("resets the count, clears the lock and sets lastLoginAt", () => {
    const user = restored({ failedLoginCount: 5, lockedUntil: at(-1000) });
    user.recordSuccessfulLogin(NOW);
    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeNull();
    expect(user.lastLoginAt).toEqual(NOW);
  });

  it("sets updatedAt to now and leaves version alone", () => {
    const user = restored({ version: 3 });
    user.recordSuccessfulLogin(NOW);
    expect(user.updatedAt).toEqual(NOW);
    expect(user.version).toBe(3);
  });
});

describe("User.markEmailVerified", () => {
  it("rejects a second call with VF_ALREADY_VERIFIED and keeps the first timestamp", () => {
    const user = restored();
    user.markEmailVerified(NOW);
    expectDomainError(() => {
      user.markEmailVerified(at(5000));
    }, "VF_ALREADY_VERIFIED");
    expect(user.emailVerifiedAt).toEqual(NOW);
  });

  it("rejects a user restored as already verified", () => {
    const user = restored({ emailVerifiedAt: new Date("2026-12-02T08:00:00.000Z") });
    expectDomainError(() => {
      user.markEmailVerified(NOW);
    }, "VF_ALREADY_VERIFIED");
    expect(user.emailVerifiedAt).toEqual(new Date("2026-12-02T08:00:00.000Z"));
  });

  it("sets emailVerifiedAt and updatedAt to now and leaves version alone", () => {
    const user = restored({ version: 3 });
    user.markEmailVerified(NOW);
    expect(user.emailVerifiedAt).toEqual(NOW);
    expect(user.updatedAt).toEqual(NOW);
    expect(user.version).toBe(3);
  });
});

describe("User dates are defensive copies", () => {
  it("is not changed when the caller mutates the now date it passed in", () => {
    const now = new Date(NOW);
    const user = restored();
    user.recordSuccessfulLogin(now);
    now.setTime(0);
    expect(user.lastLoginAt).toEqual(NOW);
    expect(user.updatedAt).toEqual(NOW);
  });

  it("is not changed when the caller mutates the lock date it passed in", () => {
    const now = new Date(NOW);
    const user = restored({ failedLoginCount: 4 });
    user.recordFailedLogin(now);
    now.setTime(0);
    expect(user.lockedUntil).toEqual(at(LOCK_MS));
  });

  it("is not changed when the caller mutates the verification date it passed in", () => {
    const now = new Date(NOW);
    const user = restored();
    user.markEmailVerified(now);
    now.setTime(0);
    expect(user.emailVerifiedAt).toEqual(NOW);
  });

  it("is not changed when the caller mutates a date returned by a getter", () => {
    const user = restored({ lockedUntil: new Date(NOW), lastLoginAt: new Date(NOW) });
    user.createdAt.setTime(0);
    user.updatedAt.setTime(0);
    user.lockedUntil?.setTime(0);
    user.lastLoginAt?.setTime(0);
    expect(user.createdAt).toEqual(new Date("2026-12-01T00:00:00.000Z"));
    expect(user.updatedAt).toEqual(new Date("2026-12-01T00:00:00.000Z"));
    expect(user.lockedUntil).toEqual(NOW);
    expect(user.lastLoginAt).toEqual(NOW);
  });

  it("is not changed when the caller mutates the dates of the state passed to restore", () => {
    const state = stateOf({ lockedUntil: new Date(NOW) });
    const user = User.restore(state);
    state.lockedUntil?.setTime(0);
    state.createdAt.setTime(0);
    expect(user.lockedUntil).toEqual(NOW);
    expect(user.createdAt).toEqual(new Date("2026-12-01T00:00:00.000Z"));
  });

  it("does not let a mutated emailVerifiedAt getter value change the state", () => {
    const user = restored();
    user.markEmailVerified(NOW);
    user.emailVerifiedAt?.setTime(0);
    expect(user.emailVerifiedAt).toEqual(NOW);
  });
});

describe("User.upgradePasswordHash", () => {
  it("replaces the password hash and sets updatedAt", () => {
    const user = restored({ passwordHash: "old-hash" });
    user.upgradePasswordHash("new-hash", NOW);
    expect(user.passwordHash).toBe("new-hash");
    expect(user.updatedAt).toEqual(NOW);
  });

  it("refuses an empty new hash with VF_INTERNAL_ERROR and keeps the old hash", () => {
    const user = restored({ passwordHash: "old-hash" });
    expectDomainError(() => {
      user.upgradePasswordHash("", NOW);
    }, "VF_INTERNAL_ERROR");
    expect(user.passwordHash).toBe("old-hash");
  });

  it("refuses a user without a password with VF_INTERNAL_ERROR, so a hash cannot be added by accident", () => {
    const user = restored({ passwordHash: null, hasExternalLogin: true });
    expectDomainError(() => {
      user.upgradePasswordHash("new-hash", NOW);
    }, "VF_INTERNAL_ERROR");
    expect(user.passwordHash).toBeNull();
  });

  it("does not touch the security stamp, the failed login count or the version", () => {
    const user = restored({ failedLoginCount: 3, securityStamp: "stamp-9", version: 7 });
    user.upgradePasswordHash("new-hash", NOW);
    expect(user.securityStamp).toBe("stamp-9");
    expect(user.failedLoginCount).toBe(3);
    expect(user.version).toBe(7);
  });
});
