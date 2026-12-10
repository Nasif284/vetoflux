import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import {
  setSignupTokenHash,
  type TransactionClient,
  withUser,
} from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
  NewUserRepositories,
  SignupRepositories,
  SignupTokenRepositories,
} from "../../application/ports/services/identity-transaction.port.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { PrismaActionTokenRepository } from "./repositories/prisma-action-token.repository.ts";
import { PrismaEmailOutboxRepository } from "./repositories/prisma-email-outbox.repository.ts";
import { PrismaExternalLoginRepository } from "./repositories/prisma-external-login.repository.ts";
import { PrismaIdentityLookupRepository } from "./repositories/prisma-identity-lookup.repository.ts";
import { PrismaRefreshTokenRepository } from "./repositories/prisma-refresh-token.repository.ts";
import { PrismaSignupRequestRepository } from "./repositories/prisma-signup-request.repository.ts";
import { PrismaUserRepository } from "./repositories/prisma-user.repository.ts";

export interface IdentityTransactionSettings {
  /** AES-256-GCM key for the email outbox payload (32 bytes). */
  emailPayloadKey: Uint8Array;
  /** Makes outbox row ids (UUIDv7). */
  newId: () => string;
}

/**
 * One database transaction per call. Each mode sets only the settings it needs (`app.user_id`,
 * `app.signup_token_hash`), so row-level security limits the repositories to those rows.
 * Commits when `work` resolves, rolls back when it rejects.
 */
export class PrismaIdentityTransaction implements IdentityTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IdentityTransactionSettings;

  constructor(prisma: PrismaClient, settings: IdentityTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asUser<T>(userId: UserId, work: (repositories: IdentityRepositories) => Promise<T>): Promise<T> {
    return withUser(this.#prisma, userId.value, (tx) => work(this.#userRepositories(tx)));
  }

  // Security: no setting at all, so the work can insert a request and queue a sign-up email but
  // read no user and no other person's pending request.
  asSignup<T>(work: (repositories: SignupRepositories) => Promise<T>): Promise<T> {
    return this.#prisma.$transaction((tx) =>
      work({
        signupRequests: new PrismaSignupRequestRepository(tx),
        emailOutbox: this.#emailOutbox(tx),
        lookups: new PrismaIdentityLookupRepository(tx),
      }),
    );
  }

  asSignupToken<T>(
    tokenHash: TokenHash,
    work: (repositories: SignupTokenRepositories) => Promise<T>,
  ): Promise<T> {
    return this.#prisma.$transaction(async (tx) => {
      await setSignupTokenHash(tx, tokenHash.toBytes());
      return work({
        signupRequests: new PrismaSignupRequestRepository(tx),
        lookups: new PrismaIdentityLookupRepository(tx),
      });
    });
  }

  asNewUser<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: NewUserRepositories) => Promise<T>,
  ): Promise<T> {
    return withUser(this.#prisma, userId.value, async (tx) => {
      await setSignupTokenHash(tx, tokenHash.toBytes());
      return work({
        ...this.#userRepositories(tx),
        signupRequests: new PrismaSignupRequestRepository(tx),
        lookups: new PrismaIdentityLookupRepository(tx),
      });
    });
  }

  #userRepositories(tx: TransactionClient): IdentityRepositories {
    return {
      users: new PrismaUserRepository(tx),
      refreshTokens: new PrismaRefreshTokenRepository(tx),
      actionTokens: new PrismaActionTokenRepository(tx),
      emailOutbox: this.#emailOutbox(tx),
      externalLogins: new PrismaExternalLoginRepository(tx),
    };
  }

  #emailOutbox(tx: TransactionClient): PrismaEmailOutboxRepository {
    return new PrismaEmailOutboxRepository(tx, {
      payloadKey: this.#settings.emailPayloadKey,
      newId: this.#settings.newId,
    });
  }
}
