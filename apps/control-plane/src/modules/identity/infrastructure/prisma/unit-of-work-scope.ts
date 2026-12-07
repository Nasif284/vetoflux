import { DomainError } from "@vetoflux/errors";
import type { Prisma } from "../../../../generated/prisma/client.ts";

/**
 * What every store in one unit of work shares: the open transaction, and which user the
 * row-level security context is set to.
 *
 * Postgres reads `app.user_id` in the `own_identity` policies. It is set with
 * `set_config(..., true)`, so it lasts only until this transaction ends and never leaks to the
 * next request that reuses the pooled connection.
 */
export class UnitOfWorkScope {
  readonly #tx: Prisma.TransactionClient;
  #userId: string | null = null;
  #open = true;

  constructor(tx: Prisma.TransactionClient) {
    this.#tx = tx;
  }

  /** The transaction. Throws once the unit of work has ended, like the in-memory fake. */
  get tx(): Prisma.TransactionClient {
    if (!this.#open) {
      throw new DomainError("VF_INTERNAL_ERROR", "a store was used after its unit of work ended");
    }
    return this.#tx;
  }

  close(): void {
    this.#open = false;
  }

  /**
   * Sets the user context to `userId`, or checks it is already that user.
   *
   * It never switches from one user to another. One unit of work serves one person; a switch
   * would let a bug in a use case read or change a second person's rows under the first
   * person's request. So a different user is refused, and the whole unit of work rolls back.
   */
  async actAs(userId: string): Promise<void> {
    if (this.#userId === userId) {
      return;
    }
    if (this.#userId !== null) {
      throw new DomainError("VF_INTERNAL_ERROR", "unit of work is already acting as another user");
    }
    await this.tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    this.#userId = userId;
  }
}
