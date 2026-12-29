import { IdentityErrors } from "../../../domain/errors/identity.errors.ts";
import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import {
  setSignupTokenHash,
  type TransactionClient,
  withUser,
} from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IIdentityRepositories,
  IIdentityTransaction,
  IInvitedUserRepositories,
  INewUserRepositories,
  ISignupRepositories,
  ISignupTokenRepositories,
} from "../../../application/ports/services/identity-transaction.port.ts";
import type { PrismaTransactionScope } from "../../../../../shared/infrastructure/prisma/transaction-scope.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { PrismaActionTokenRepository } from "../prisma-action-token.repository.ts";
import { PrismaEmailOutboxRepository } from "../prisma-email-outbox.repository.ts";
import { PrismaExternalLoginRepository } from "../prisma-external-login.repository.ts";
import { PrismaIdentityLookupRepository } from "../prisma-identity-lookup.repository.ts";
import { PrismaRefreshTokenRepository } from "../prisma-refresh-token.repository.ts";
import { PrismaSignupRequestRepository } from "../prisma-signup-request.repository.ts";
import { PrismaUserRepository } from "../prisma-user.repository.ts";

export interface IIdentityTransactionSettings {
  emailPayloadKey: Uint8Array;
  newId: () => string;
}

export class PrismaIdentityTransaction implements IIdentityTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IIdentityTransactionSettings;
  readonly #scope: PrismaTransactionScope;

  constructor(
    prisma: PrismaClient,
    settings: IIdentityTransactionSettings,
    scope: PrismaTransactionScope,
  ) {
    this.#prisma = prisma;
    this.#settings = settings;
    this.#scope = scope;
  }

  asUser<T>(userId: UserId, work: (repositories: IIdentityRepositories) => Promise<T>): Promise<T> {
    return withUser(this.#prisma, userId.value, (tx) => work(this.#userRepositories(tx)));
  }

  asSignup<T>(work: (repositories: ISignupRepositories) => Promise<T>): Promise<T> {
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
    work: (repositories: ISignupTokenRepositories) => Promise<T>,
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
    work: (repositories: INewUserRepositories) => Promise<T>,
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

  // Security: the scope is the one workspaces joins, so the account commits only with the invite.
  asNewInvitedUser<T>(
    userId: UserId,
    work: (repositories: IInvitedUserRepositories) => Promise<T>,
  ): Promise<T> {
    return this.#scope.run({ userId: userId.value }, async (tx) => {
      const result = await work({
        ...this.#userRepositories(tx),
        lookups: new PrismaIdentityLookupRepository(tx),
      });
      // Security: a verified account commits only if workspaces confirmed it redeemed the invite.
      if (!this.#scope.isConfirmed()) {
        throw IdentityErrors.invitedUserScopeMismatch();
      }
      return result;
    });
  }

  #userRepositories(tx: TransactionClient): IIdentityRepositories {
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
