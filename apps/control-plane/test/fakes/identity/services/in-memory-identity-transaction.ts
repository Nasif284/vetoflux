import type { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
  NewUserRepositories,
  SignupRepositories,
  SignupTokenRepositories,
} from "../../../../src/modules/identity/application/ports/services/identity-transaction.port.ts";
import { InMemoryActionTokenRepository } from "../repositories/in-memory-action-token.repository.ts";
import { InMemoryEmailOutboxRepository } from "../repositories/in-memory-email-outbox.repository.ts";
import { InMemoryIdentityLookupRepository } from "../repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryExternalLoginRepository } from "../repositories/in-memory-external-login.repository.ts";
import { InMemoryRefreshTokenRepository } from "../repositories/in-memory-refresh-token.repository.ts";
import { InMemorySignupRequestRepository } from "../repositories/in-memory-signup-request.repository.ts";
import { InMemoryUserRepository } from "../repositories/in-memory-user.repository.ts";
import type { InMemoryIdentityStore } from "../repositories/in-memory-identity-store.ts";

// Restores the store when `work` rejects, so a test can prove that nothing was written.
export class InMemoryIdentityTransaction implements IdentityTransaction {
  /** User ids given to `asUser` and `asNewUser`, in order. */
  readonly usersSeen: UserId[] = [];
  /** Token hashes given to `asSignupToken`, in order. */
  readonly signupTokenHashesSeen: TokenHash[] = [];
  readonly #store: InMemoryIdentityStore;
  // Public, so a test can make one repository fail (for example `emailOutbox.failWith`).
  readonly repositories: {
    users: InMemoryUserRepository;
    refreshTokens: InMemoryRefreshTokenRepository;
    actionTokens: InMemoryActionTokenRepository;
    emailOutbox: InMemoryEmailOutboxRepository;
    externalLogins: InMemoryExternalLoginRepository;
  };

  /** The lookups every bag carries; public so a test can stage an answer (`answerEmailWith`). */
  readonly lookups: InMemoryIdentityLookupRepository;

  // True while a `work` callback runs, so a test can prove something happened outside any transaction.
  isOpen = false;
  // Public, like `repositories`, so a test can make the sign-up repositories fail.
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
    work: (repositories: IdentityRepositories) => Promise<T>,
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

  async asSignup<T>(work: (repositories: SignupRepositories) => Promise<T>): Promise<T> {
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
    work: (repositories: SignupTokenRepositories) => Promise<T>,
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
    work: (repositories: NewUserRepositories) => Promise<T>,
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
}
