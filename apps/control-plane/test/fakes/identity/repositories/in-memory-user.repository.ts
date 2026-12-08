import { DomainError } from "@vetoflux/errors";
import type { User } from "../../../../src/modules/identity/domain/entities/user.entity.ts";
import type { UserRepository } from "../../../../src/modules/identity/application/ports/repositories/user.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

export class InMemoryUserRepository implements UserRepository {
  readonly #store: InMemoryIdentityStore;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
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
}
