import type { KeyProvider } from "@vetoflux/crypto";
import { DomainError } from "@vetoflux/errors";
import { isDatabaseUnavailable } from "../../../../infrastructure/prisma/database-errors.ts";
import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import type { IdGenerator } from "../../application/ports/id-generator.ts";
import type {
  IdentityStores,
  IdentityUnitOfWork,
} from "../../application/ports/identity-unit-of-work.ts";
import { PrismaActionTokenStore } from "./prisma-action-token-store.ts";
import { PrismaEmailOutbox } from "./prisma-email-outbox.ts";
import { PrismaRefreshTokenStore } from "./prisma-refresh-token-store.ts";
import { PrismaUserStore } from "./prisma-user-store.ts";
import { UnitOfWorkScope } from "./unit-of-work-scope.ts";

/**
 * Written out instead of relying on Prisma's defaults: wait at most 2 s for a pooled connection
 * and let a unit of work run at most 5 s. Units of work are short (no Argon2 inside), so a
 * longer one means something is stuck, and it is better to fail than to hold the pool.
 */
const TRANSACTION_LIMITS = { maxWait: 2_000, timeout: 5_000 };

export interface PrismaIdentityUnitOfWorkDeps {
  /** Connected as s4_app (see createPrismaClient). */
  readonly prisma: PrismaClient;
  /** Row IDs for outbox emails. */
  readonly ids: IdGenerator;
  /** The key that encrypts outbox payloads (they hold one-time links). */
  readonly emailPayloadKeys: KeyProvider;
}

/**
 * One Postgres transaction per `run` (spec §4.8). Everything `work` writes is committed if it
 * resolves and rolled back if it throws.
 */
export class PrismaIdentityUnitOfWork implements IdentityUnitOfWork {
  readonly #deps: PrismaIdentityUnitOfWorkDeps;

  constructor(deps: PrismaIdentityUnitOfWorkDeps) {
    this.#deps = deps;
  }

  async run<T>(userId: string | null, work: (stores: IdentityStores) => Promise<T>): Promise<T> {
    try {
      return await this.#transaction(userId, work);
    } catch (error) {
      // An outage or a time limit becomes 503 VF_DEPENDENCY_UNAVAILABLE (spec §10): the request
      // still fails, but the client knows it may retry. Every other error goes up unchanged.
      if (isDatabaseUnavailable(error)) {
        throw new DomainError("VF_DEPENDENCY_UNAVAILABLE", "the database is unavailable", {
          cause: error,
        });
      }
      throw error;
    }
  }

  #transaction<T>(userId: string | null, work: (stores: IdentityStores) => Promise<T>): Promise<T> {
    return this.#deps.prisma.$transaction(async (tx) => {
      const scope = new UnitOfWorkScope(tx);
      try {
        // With null, no context is set: until a lookup finds the user, the identity tables
        // show no rows at all.
        if (userId !== null) {
          await scope.actAs(userId);
        }
        return await work({
          users: new PrismaUserStore(scope),
          refreshTokens: new PrismaRefreshTokenStore(scope),
          actionTokens: new PrismaActionTokenStore(scope),
          outbox: new PrismaEmailOutbox(scope, this.#deps.ids, this.#deps.emailPayloadKeys),
        });
      } finally {
        scope.close();
      }
    }, TRANSACTION_LIMITS);
  }
}
