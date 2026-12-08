import type { RefreshToken } from "../../../../src/modules/identity/domain/entities/refresh-token.entity.ts";
import type { RefreshTokenRepository } from "../../../../src/modules/identity/application/ports/repositories/refresh-token.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  readonly #store: InMemoryIdentityStore;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  add(token: RefreshToken): Promise<void> {
    const hash = token.tokenHash.toBytes();
    const duplicate = [...this.#store.refreshTokens.values()].some(
      (stored) => stored.id === token.id || sameBytes(stored.tokenHash.toBytes(), hash),
    );
    if (duplicate) {
      return Promise.reject(new Error("unique violation on user_refresh_tokens"));
    }
    this.#store.refreshTokens.set(token.id, token);
    return Promise.resolve();
  }
}
