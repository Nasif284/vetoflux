import { Prisma, type PrismaClient } from "../../../../../generated/prisma/client.ts";
import type {
  ConfigPublishRepositories,
  ConfigPublishTransaction,
} from "../../../application/ports/services/config-publish-transaction.port.ts";
import { PrismaBundleSourceRepository } from "../../repositories/prisma-bundle-source.repository.ts";
import { PrismaPublicationQueueRepository } from "../../repositories/prisma-publication-queue.repository.ts";

export class PrismaConfigPublishTransaction implements ConfigPublishTransaction {
  readonly #prisma: PrismaClient;
  readonly #timeoutMs: number;

  constructor(prisma: PrismaClient, options: { timeoutMs: number }) {
    this.#prisma = prisma;
    this.#timeoutMs = options.timeoutMs;
  }

  run<T>(work: (repositories: ConfigPublishRepositories) => Promise<T>): Promise<T> {
    return this.#prisma.$transaction(
      (tx) =>
        work({
          queue: new PrismaPublicationQueueRepository(tx),
          source: new PrismaBundleSourceRepository(tx),
        }),
      {
        // One moment for every read, so a bundle holds exactly the state of its config version.
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: this.#timeoutMs,
      },
    );
  }
}
