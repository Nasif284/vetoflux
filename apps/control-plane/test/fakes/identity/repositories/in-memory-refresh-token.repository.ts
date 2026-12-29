import { RefreshToken } from "../../../../src/modules/identity/domain/entities/refresh-token.entity.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { IRefreshTokenRepository } from "../../../../src/modules/identity/application/ports/repositories/refresh-token.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

function copyOf(token: RefreshToken, changes: { revokedAt?: Date } = {}): RefreshToken {
  return RefreshToken.restore({
    id: token.id,
    userId: token.userId,
    tokenHash: token.tokenHash,
    familyId: token.familyId,
    familyExpiresAt: token.familyExpiresAt,
    expiresAt: token.expiresAt,
    replacedById: token.replacedById,
    revokedAt: changes.revokedAt ?? token.revokedAt,
    ip: token.ip,
    userAgent: token.userAgent,
    createdAt: token.createdAt,
  });
}

export class InMemoryRefreshTokenRepository implements IRefreshTokenRepository {
  readonly #store: InMemoryIdentityStore;
  #revokeAllFailure: Error | null = null;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  failRevokeAllWith(error: Error): void {
    this.#revokeAllFailure = error;
  }

  findByHashForUpdate(hash: TokenHash): Promise<RefreshToken | null> {
    const found = [...this.#store.refreshTokens.values()].find((stored) =>
      sameBytes(stored.tokenHash.toBytes(), hash.toBytes()),
    );
    return Promise.resolve(found === undefined ? null : copyOf(found));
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

  save(token: RefreshToken): Promise<void> {
    if (!this.#store.refreshTokens.has(token.id)) {
      return Promise.reject(new Error("save of a refresh token that was never added"));
    }
    if (token.replacedById !== null && !this.#store.refreshTokens.has(token.replacedById)) {
      return Promise.reject(new Error("foreign key violation on replaced_by_id"));
    }
    this.#store.refreshTokens.set(token.id, copyOf(token));
    return Promise.resolve();
  }

  revokeFamily(familyId: string, now: Date): Promise<void> {
    for (const stored of [...this.#store.refreshTokens.values()]) {
      if (stored.familyId === familyId && stored.revokedAt === null) {
        this.#store.refreshTokens.set(stored.id, copyOf(stored, { revokedAt: now }));
      }
    }
    return Promise.resolve();
  }

  revokeAllForUser(userId: UserId, now: Date): Promise<void> {
    if (this.#revokeAllFailure !== null) {
      return Promise.reject(this.#revokeAllFailure);
    }
    for (const stored of [...this.#store.refreshTokens.values()]) {
      if (stored.userId.equals(userId) && stored.revokedAt === null) {
        this.#store.refreshTokens.set(stored.id, copyOf(stored, { revokedAt: now }));
      }
    }
    return Promise.resolve();
  }
}
