import type { KeyProvider } from "@vetoflux/crypto";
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

  run<T>(userId: string | null, work: (stores: IdentityStores) => Promise<T>): Promise<T> {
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
    });
  }
}
