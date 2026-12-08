import type { EmailAddress } from "../../../../src/modules/identity/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../../../../src/modules/identity/application/ports/repositories/identity-lookup.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

export class InMemoryIdentityLookupRepository implements IdentityLookupRepository {
  readonly #store: InMemoryIdentityStore;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  findUserIdByEmail(email: EmailAddress): Promise<UserId | null> {
    const user = [...this.#store.users.values()].find((stored) => stored.email.equals(email));
    return Promise.resolve(user === undefined ? null : user.id);
  }
}
