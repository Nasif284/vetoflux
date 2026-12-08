import type { ActionToken } from "../../../../src/modules/identity/domain/entities/action-token.entity.ts";
import type { ActionTokenRepository } from "../../../../src/modules/identity/application/ports/repositories/action-token.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export class InMemoryActionTokenRepository implements ActionTokenRepository {
  readonly #store: InMemoryIdentityStore;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  add(token: ActionToken): Promise<void> {
    const hash = token.tokenHash.toBytes();
    const duplicate = [...this.#store.actionTokens.values()].some(
      (stored) => stored.id === token.id || sameBytes(stored.tokenHash.toBytes(), hash),
    );
    if (duplicate) {
      return Promise.reject(new Error("unique violation on user_action_tokens"));
    }
    this.#store.actionTokens.set(token.id, token);
    return Promise.resolve();
  }
}
