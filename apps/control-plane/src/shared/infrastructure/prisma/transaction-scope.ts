import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { SharedErrors } from "../../domain/errors/shared.errors.ts";
import { withUser, type TransactionClient } from "./rls-context.ts";

// One user transaction a second module can join: docs/specs/s4-invite-onboarding.md §3.2
export class PrismaTransactionScope {
  readonly #prisma: PrismaClient;
  readonly #open = new AsyncLocalStorage<TransactionClient>();

  constructor(prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  async run<T>(
    context: { userId: string },
    work: (tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (this.#open.getStore() !== undefined) {
      throw SharedErrors.transactionScopeAlreadyOpen();
    }
    return withUser(this.#prisma, context.userId, (tx) => this.#open.run(tx, () => work(tx)));
  }

  async join<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    const tx = this.#open.getStore();
    // Security: never open a fresh transaction here, it would lack the scope's RLS settings.
    if (tx === undefined) {
      throw SharedErrors.noOpenTransactionScope();
    }
    return work(tx);
  }
}
