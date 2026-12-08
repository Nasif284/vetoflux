import { ActionToken } from "../../../../src/modules/identity/domain/entities/action-token.entity.ts";
import type { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import type { ActionTokenRepository } from "../../../../src/modules/identity/application/ports/repositories/action-token.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";
import { sameBytes } from "./in-memory-refresh-token.repository.ts";

// Hands out and stores copies, like a database, so a rolled-back transaction leaves rows as they were.
function copyOf(token: ActionToken): ActionToken {
  return ActionToken.restore({
    id: token.id,
    userId: token.userId,
    purpose: token.purpose,
    tokenHash: token.tokenHash,
    expiresAt: token.expiresAt,
    usedAt: token.usedAt,
    requestedIp: token.requestedIp,
    createdAt: token.createdAt,
  });
}

export class InMemoryActionTokenRepository implements ActionTokenRepository {
  readonly #store: InMemoryIdentityStore;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  findByHashForUpdate(hash: TokenHash): Promise<ActionToken | null> {
    const found = [...this.#store.actionTokens.values()].find((stored) =>
      sameBytes(stored.tokenHash.toBytes(), hash.toBytes()),
    );
    return Promise.resolve(found === undefined ? null : copyOf(found));
  }

  add(token: ActionToken): Promise<void> {
    const hash = token.tokenHash.toBytes();
    const duplicate = [...this.#store.actionTokens.values()].some(
      (stored) => stored.id === token.id || sameBytes(stored.tokenHash.toBytes(), hash),
    );
    if (duplicate) {
      return Promise.reject(new Error("unique violation on user_action_tokens"));
    }
    this.#store.actionTokens.set(token.id, copyOf(token));
    return Promise.resolve();
  }

  save(token: ActionToken): Promise<void> {
    if (!this.#store.actionTokens.has(token.id)) {
      return Promise.reject(new Error("save of an action token that was never added"));
    }
    this.#store.actionTokens.set(token.id, copyOf(token));
    return Promise.resolve();
  }
}
