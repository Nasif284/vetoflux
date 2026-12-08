import type { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../../../../src/modules/identity/application/ports/services/identity-transaction.port.ts";
import { InMemoryRefreshTokenRepository } from "../repositories/in-memory-refresh-token.repository.ts";
import type { InMemoryIdentityStore } from "../repositories/in-memory-identity-store.ts";

// Restores the store when `work` rejects, so a test can prove that nothing was written.
export class InMemoryIdentityTransaction implements IdentityTransaction {
  readonly usersSeen: UserId[] = [];
  readonly #store: InMemoryIdentityStore;
  readonly #repositories: IdentityRepositories;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
    this.#repositories = { refreshTokens: new InMemoryRefreshTokenRepository(store) };
  }

  async asUser<T>(
    userId: UserId,
    work: (repositories: IdentityRepositories) => Promise<T>,
  ): Promise<T> {
    this.usersSeen.push(userId);
    const before = this.#store.snapshot();
    try {
      return await work(this.#repositories);
    } catch (error) {
      this.#store.restore(before);
      throw error;
    }
  }
}
