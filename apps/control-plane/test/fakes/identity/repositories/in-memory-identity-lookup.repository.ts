import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { IIdentityLookupRepository } from "../../../../src/modules/identity/application/ports/repositories/identity-lookup.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";
import { sameBytes } from "./in-memory-refresh-token.repository.ts";
import { type ExternalLoginProvider } from "../../../../src/modules/identity/domain/enums/external-login-provider.enum.ts";

export class InMemoryIdentityLookupRepository implements IIdentityLookupRepository {
  readonly #store: InMemoryIdentityStore;
  #emailAnswer: { id: UserId | null } | null = null;
  #refreshTokenAnswer: { id: UserId | null } | null = null;
  #actionTokenAnswer: { id: UserId | null } | null = null;
  #externalLoginAnswer: { id: UserId | null } | null = null;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  answerEmailWith(id: UserId | null): void {
    this.#emailAnswer = { id };
  }

  answerRefreshTokenWith(id: UserId | null): void {
    this.#refreshTokenAnswer = { id };
  }

  answerActionTokenWith(id: UserId | null): void {
    this.#actionTokenAnswer = { id };
  }

  answerExternalLoginWith(id: UserId | null): void {
    this.#externalLoginAnswer = { id };
  }

  findUserIdByEmail(email: EmailAddress): Promise<UserId | null> {
    if (this.#emailAnswer !== null) {
      return Promise.resolve(this.#emailAnswer.id);
    }
    const user = [...this.#store.users.values()].find((stored) => stored.email.equals(email));
    return Promise.resolve(user === undefined ? null : user.id);
  }

  findUserIdByRefreshTokenHash(hash: TokenHash): Promise<UserId | null> {
    if (this.#refreshTokenAnswer !== null) {
      return Promise.resolve(this.#refreshTokenAnswer.id);
    }
    const token = [...this.#store.refreshTokens.values()].find((stored) =>
      sameBytes(stored.tokenHash.toBytes(), hash.toBytes()),
    );
    return Promise.resolve(token === undefined ? null : token.userId);
  }

  findUserIdByActionTokenHash(hash: TokenHash): Promise<UserId | null> {
    if (this.#actionTokenAnswer !== null) {
      return Promise.resolve(this.#actionTokenAnswer.id);
    }
    const token = [...this.#store.actionTokens.values()].find((stored) =>
      sameBytes(stored.tokenHash.toBytes(), hash.toBytes()),
    );
    return Promise.resolve(token === undefined ? null : token.userId);
  }

  findUserIdByExternalLogin(
    provider: ExternalLoginProvider,
    providerUserId: string,
  ): Promise<UserId | null> {
    if (this.#externalLoginAnswer !== null) {
      return Promise.resolve(this.#externalLoginAnswer.id);
    }
    const login = [...this.#store.externalLogins.values()].find(
      (stored) =>
        (stored.provider as string) === provider && stored.providerUserId === providerUserId,
    );
    return Promise.resolve(login === undefined ? null : login.userId);
  }
}
