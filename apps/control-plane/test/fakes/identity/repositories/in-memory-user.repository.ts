import { DomainError } from "@vetoflux/errors";
import { User } from "../../../../src/modules/identity/domain/entities/user.entity.ts";
import type { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import type { UserRepository } from "../../../../src/modules/identity/application/ports/repositories/user.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

// Hands out and stores copies, like a database: changing a loaded user changes nothing until
// `save`, and a rolled-back transaction leaves the stored user as it was.
function copyOf(user: User, version = user.version): User {
  return User.restore({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    passwordHash: user.passwordHash,
    securityStamp: user.securityStamp,
    emailVerifiedAt: user.emailVerifiedAt,
    failedLoginCount: user.failedLoginCount,
    lockedUntil: user.lockedUntil,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    version,
  });
}

export class InMemoryUserRepository implements UserRepository {
  readonly #store: InMemoryIdentityStore;
  readonly lockedIds: string[] = [];

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  findById(id: UserId): Promise<User | null> {
    const stored = this.#store.users.get(id.value);
    return Promise.resolve(stored === undefined ? null : copyOf(stored));
  }

  // The fake runs one request at a time, so there is nothing to lock; it records the call so a
  // test can check that the use case asked for the lock.
  findByIdForUpdate(id: UserId): Promise<User | null> {
    this.lockedIds.push(id.value);
    return this.findById(id);
  }

  add(user: User): Promise<void> {
    const stored = [...this.#store.users.values()];
    if (stored.some((existing) => existing.id.equals(user.id))) {
      return Promise.reject(new Error("unique violation on users.id"));
    }
    // Like the citext unique index: the email is taken in any letter case.
    if (stored.some((existing) => existing.email.equals(user.email))) {
      return Promise.reject(new DomainError("VF_CONFLICT", "An account with this email exists."));
    }
    this.#store.users.set(user.id.value, user);
    return Promise.resolve();
  }

  save(user: User): Promise<void> {
    const stored = this.#store.users.get(user.id.value);
    if (stored === undefined) {
      return Promise.reject(new Error("save of a user that was never added"));
    }
    if (stored.version !== user.version) {
      return Promise.reject(new DomainError("VF_VERSION_CONFLICT", "The user changed meanwhile."));
    }
    this.#store.users.set(user.id.value, copyOf(user, user.version + 1));
    return Promise.resolve();
  }
}
