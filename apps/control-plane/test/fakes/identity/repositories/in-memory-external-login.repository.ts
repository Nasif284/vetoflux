import type { ExternalLogin } from "../../../../src/modules/identity/domain/entities/external-login.entity.ts";
import type { IExternalLoginRepository } from "../../../../src/modules/identity/application/ports/repositories/external-login.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";
import { IdentityErrors } from "../../../../src/modules/identity/domain/errors/identity.errors.ts";

function sameProvider(a: string, b: string): boolean {
  return a === b;
}

export class InMemoryExternalLoginRepository implements IExternalLoginRepository {
  readonly #store: InMemoryIdentityStore;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  add(login: ExternalLogin): Promise<void> {
    const stored = [...this.#store.externalLogins.values()];
    const accountTaken = stored.some(
      (existing) =>
        sameProvider(existing.provider, login.provider) &&
        existing.providerUserId === login.providerUserId,
    );
    const userHasProvider = stored.some(
      (existing) =>
        sameProvider(existing.provider, login.provider) && existing.userId.equals(login.userId),
    );
    if (accountTaken || userHasProvider) {
      return Promise.reject(IdentityErrors.externalLoginLinked());
    }
    this.#store.externalLogins.set(login.id, login);
    return Promise.resolve();
  }
}
