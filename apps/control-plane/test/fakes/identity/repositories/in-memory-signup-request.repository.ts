import { SignupRequest } from "../../../../src/modules/identity/domain/entities/signup-request.entity.ts";
import type { EmailAddress } from "../../../../src/modules/identity/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import type { SignupRequestRepository } from "../../../../src/modules/identity/application/ports/repositories/signup-request.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";
import { sameBytes } from "./in-memory-refresh-token.repository.ts";

// Hands out and stores copies, like a database, so a rolled-back transaction leaves rows as they were.
function copyOf(request: SignupRequest): SignupRequest {
  return SignupRequest.restore({
    id: request.id,
    email: request.email,
    tokenHash: request.tokenHash,
    expiresAt: request.expiresAt,
    usedAt: request.usedAt,
    requestedIp: request.requestedIp,
    createdAt: request.createdAt,
  });
}

export class InMemorySignupRequestRepository implements SignupRequestRepository {
  readonly #store: InMemoryIdentityStore;
  readonly #visibleHash: TokenHash | null;

  /**
   * With `visibleHash`, the repository sees only the request with that hash, like the database
   * after `app.signup_token_hash` is set. Without it, it sees every request.
   */
  constructor(store: InMemoryIdentityStore, visibleHash: TokenHash | null = null) {
    this.#store = store;
    this.#visibleHash = visibleHash;
  }

  add(request: SignupRequest): Promise<void> {
    const hash = request.tokenHash.toBytes();
    const duplicate = [...this.#store.signupRequests.values()].some(
      (stored) => stored.id === request.id || sameBytes(stored.tokenHash.toBytes(), hash),
    );
    if (duplicate) {
      return Promise.reject(new Error("unique violation on signup_requests"));
    }
    this.#store.signupRequests.set(request.id, copyOf(request));
    return Promise.resolve();
  }

  findByHash(hash: TokenHash): Promise<SignupRequest | null> {
    return Promise.resolve(this.#find(hash));
  }

  // No row locks in memory; tests run one request at a time. Like the database, it sees only
  // unused requests: the UPDATE policy hides a used row from FOR UPDATE.
  findByHashForUpdate(hash: TokenHash): Promise<SignupRequest | null> {
    const found = this.#find(hash);
    return Promise.resolve(found === null || found.usedAt !== null ? null : found);
  }

  save(request: SignupRequest): Promise<void> {
    if (!this.#store.signupRequests.has(request.id)) {
      return Promise.reject(new Error("save of a sign-up request that was never added"));
    }
    this.#store.signupRequests.set(request.id, copyOf(request));
    return Promise.resolve();
  }

  countCreatedSince(email: EmailAddress, since: Date): Promise<number> {
    const count = [...this.#store.signupRequests.values()].filter(
      (stored) => stored.email.equals(email) && stored.createdAt.getTime() >= since.getTime(),
    ).length;
    return Promise.resolve(count);
  }

  #find(hash: TokenHash): SignupRequest | null {
    if (this.#visibleHash !== null && !sameBytes(this.#visibleHash.toBytes(), hash.toBytes())) {
      return null;
    }
    const found = [...this.#store.signupRequests.values()].find((stored) =>
      sameBytes(stored.tokenHash.toBytes(), hash.toBytes()),
    );
    return found === undefined ? null : copyOf(found);
  }
}
