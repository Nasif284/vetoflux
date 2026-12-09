import { DomainError } from "@vetoflux/errors";
import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import { withUser } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../../application/ports/services/identity-transaction.port.ts";
import type { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import { PrismaActionTokenRepository } from "./repositories/prisma-action-token.repository.ts";
import { PrismaEmailOutboxRepository } from "./repositories/prisma-email-outbox.repository.ts";
import { PrismaExternalLoginRepository } from "./repositories/prisma-external-login.repository.ts";
import { PrismaRefreshTokenRepository } from "./repositories/prisma-refresh-token.repository.ts";
import { PrismaUserRepository } from "./repositories/prisma-user.repository.ts";

export interface IdentityTransactionSettings {
  /** AES-256-GCM key for the email outbox payload (32 bytes). */
  emailPayloadKey: Uint8Array;
  /** Makes outbox row ids (UUIDv7). */
  newId: () => string;
}

/**
 * One database transaction per `asUser` call, with `app.user_id` set, so row-level security
 * limits every repository to that user's rows. Commits when `work` resolves, rolls back when it
 * rejects.
 */
export class PrismaIdentityTransaction implements IdentityTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IdentityTransactionSettings;

  constructor(prisma: PrismaClient, settings: IdentityTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asUser<T>(userId: UserId, work: (repositories: IdentityRepositories) => Promise<T>): Promise<T> {
    return withUser(this.#prisma, userId.value, (tx) =>
      work({
        users: new PrismaUserRepository(tx),
        refreshTokens: new PrismaRefreshTokenRepository(tx),
        actionTokens: new PrismaActionTokenRepository(tx),
        emailOutbox: new PrismaEmailOutboxRepository(tx, {
          payloadKey: this.#settings.emailPayloadKey,
          newId: this.#settings.newId,
        }),
        externalLogins: new PrismaExternalLoginRepository(tx),
      }),
    );
  }

  // TODO(docs/specs/s4-sign-in.md step 45): open the transaction once `signup_requests` exists.
  // Security: until then it fails closed and runs no work.
  asSignup<T>(): Promise<T> {
    return Promise.reject(new DomainError("VF_INTERNAL", "Sign-up is not available yet."));
  }

  // TODO(docs/specs/s4-sign-in.md step 45): open the transaction once `signup_requests` exists.
  asSignupToken<T>(): Promise<T> {
    return Promise.reject(new DomainError("VF_INTERNAL", "Sign-up is not available yet."));
  }

  // TODO(docs/specs/s4-sign-in.md step 45): open the transaction once `signup_requests` exists.
  asNewUser<T>(): Promise<T> {
    return Promise.reject(new DomainError("VF_INTERNAL", "Sign-up is not available yet."));
  }
}
