import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type {
  IIdentityRepositories,
  IIdentityTransaction,
  IInvitedUserRepositories,
  INewUserRepositories,
  ISignupRepositories,
  ISignupTokenRepositories,
} from "../../../../src/modules/identity/application/ports/services/identity-transaction.port.ts";
import { InMemoryActionTokenRepository } from "../repositories/in-memory-action-token.repository.ts";
import { InMemoryEmailOutboxRepository } from "../repositories/in-memory-email-outbox.repository.ts";
import { InMemoryIdentityLookupRepository } from "../repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryExternalLoginRepository } from "../repositories/in-memory-external-login.repository.ts";
import { InMemoryRefreshTokenRepository } from "../repositories/in-memory-refresh-token.repository.ts";
import { InMemorySignupRequestRepository } from "../repositories/in-memory-signup-request.repository.ts";
import { InMemoryUserRepository } from "../repositories/in-memory-user.repository.ts";
import type { InMemoryIdentityStore } from "../repositories/in-memory-identity-store.ts";

export class InMemoryIdentityTransaction implements IIdentityTransaction {
  readonly usersSeen: UserId[] = [];
  readonly signupTokenHashesSeen: TokenHash[] = [];
  readonly newInvitedUsersSeen: UserId[] = [];
  readonly #store: InMemoryIdentityStore;
  readonly repositories: {
    users: InMemoryUserRepository;
    refreshTokens: InMemoryRefreshTokenRepository;
    actionTokens: InMemoryActionTokenRepository;
    emailOutbox: InMemoryEmailOutboxRepository;
    externalLogins: InMemoryExternalLoginRepository;
  };

  readonly lookups: InMemoryIdentityLookupRepository;

  isOpen = false;
  readonly signupRepositories: {
    signupRequests: InMemorySignupRequestRepository;
    emailOutbox: InMemoryEmailOutboxRepository;
  };

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
    this.lookups = new InMemoryIdentityLookupRepository(store);
    this.repositories = {
      users: new InMemoryUserRepository(store),
      refreshTokens: new InMemoryRefreshTokenRepository(store),
      actionTokens: new InMemoryActionTokenRepository(store),
      emailOutbox: new InMemoryEmailOutboxRepository(store),
      externalLogins: new InMemoryExternalLoginRepository(store),
    };
    this.signupRepositories = {
      signupRequests: new InMemorySignupRequestRepository(store),
      emailOutbox: this.repositories.emailOutbox,
    };
  }

  async asUser<T>(
    userId: UserId,
    work: (repositories: IIdentityRepositories) => Promise<T>,
  ): Promise<T> {
    this.usersSeen.push(userId);
    const before = this.#store.snapshot();
    this.isOpen = true;
    try {
      return await work(this.repositories);
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
    }
  }

  async asSignup<T>(work: (repositories: ISignupRepositories) => Promise<T>): Promise<T> {
    const before = this.#store.snapshot();
    this.isOpen = true;
    try {
      return await work({ ...this.signupRepositories, lookups: this.lookups });
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
    }
  }

  async asSignupToken<T>(
    tokenHash: TokenHash,
    work: (repositories: ISignupTokenRepositories) => Promise<T>,
  ): Promise<T> {
    this.signupTokenHashesSeen.push(tokenHash);
    const before = this.#store.snapshot();
    this.isOpen = true;
    try {
      return await work({
        signupRequests: new InMemorySignupRequestRepository(this.#store, tokenHash),
        lookups: this.lookups,
      });
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
    }
  }

  async asNewUser<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: INewUserRepositories) => Promise<T>,
  ): Promise<T> {
    this.usersSeen.push(userId);
    this.signupTokenHashesSeen.push(tokenHash);
    const before = this.#store.snapshot();
    this.isOpen = true;
    try {
      return await work({
        ...this.repositories,
        signupRequests: new InMemorySignupRequestRepository(this.#store, tokenHash),
        lookups: this.lookups,
      });
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
    }
  }

  async asNewInvitedUser<T>(
    userId: UserId,
    work: (repositories: IInvitedUserRepositories) => Promise<T>,
  ): Promise<T> {
    this.usersSeen.push(userId);
    this.newInvitedUsersSeen.push(userId);
    const before = this.#store.snapshot();
    this.isOpen = true;
    try {
      return await work({ ...this.repositories, lookups: this.lookups });
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
    }
  }
}
