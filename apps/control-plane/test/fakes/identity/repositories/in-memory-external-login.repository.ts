import { DomainError } from "@vetoflux/errors";
import type { ExternalLogin } from "../../../../src/modules/identity/domain/entities/external-login.entity.ts";
import type { ExternalLoginRepository } from "../../../../src/modules/identity/application/ports/repositories/external-login.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

// "google" is the only provider today, so a plain `===` is always true to the linter; comparing
// as strings keeps the fake right when a second provider is added.
function sameProvider(a: string, b: string): boolean {
  return a === b;
}

export class InMemoryExternalLoginRepository implements ExternalLoginRepository {
  readonly #store: InMemoryIdentityStore;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  add(login: ExternalLogin): Promise<void> {
    const stored = [...this.#store.externalLogins.values()];
    // Like the unique index on (provider, provider_user_id).
    const accountTaken = stored.some(
      (existing) =>
        sameProvider(existing.provider, login.provider) &&
        existing.providerUserId === login.providerUserId,
    );
    // Like the unique index on (user_id, provider).
    const userHasProvider = stored.some(
      (existing) =>
        sameProvider(existing.provider, login.provider) && existing.userId.equals(login.userId),
    );
    if (accountTaken || userHasProvider) {
      return Promise.reject(new DomainError("VF_CONFLICT", "This external login already exists."));
    }
    this.#store.externalLogins.set(login.id, login);
    return Promise.resolve();
  }
}
