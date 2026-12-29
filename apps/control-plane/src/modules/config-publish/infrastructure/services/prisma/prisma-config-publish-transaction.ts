import { Prisma, type PrismaClient } from "../../../../../generated/prisma/client.ts";
import type {
  IConfigPublishRepositories,
  IConfigPublishTransaction,
} from "../../../application/ports/services/config-publish-transaction.port.ts";
import { ConfigPublishErrors } from "../../../domain/errors/config-publish.errors.ts";
import { PrismaBundleSourceRepository } from "../../repositories/prisma-bundle-source.repository.ts";
import { PrismaPublicationQueueRepository } from "../../repositories/prisma-publication-queue.repository.ts";

const MAX_CONNECTION_WAIT_MS = 2_000;
const ROLLBACK_GRACE_MS = 2_000;

export class PrismaConfigPublishTransaction implements IConfigPublishTransaction {
  readonly #prisma: PrismaClient;
  readonly #timeoutMs: number;

  constructor(prisma: PrismaClient, options: { timeoutMs: number }) {
    this.#prisma = prisma;
    this.#timeoutMs = options.timeoutMs;
  }

  // Prisma's own timeout waits for the rollback, which never returns on a silent connection.
  async run<T>(work: (repositories: IConfigPublishRepositories) => Promise<T>): Promise<T> {
    const limitMs = MAX_CONNECTION_WAIT_MS + this.#timeoutMs + ROLLBACK_GRACE_MS;
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(ConfigPublishErrors.transactionTimedOut());
      }, limitMs);
    });
    try {
      return await Promise.race([this.#transaction(work), tooLate]);
    } finally {
      clearTimeout(timer);
    }
  }

  #transaction<T>(work: (repositories: IConfigPublishRepositories) => Promise<T>): Promise<T> {
    return this.#prisma.$transaction(
      (tx) =>
        work({
          queue: new PrismaPublicationQueueRepository(tx),
          source: new PrismaBundleSourceRepository(tx),
        }),
      {
        // One moment for every read, so a bundle holds exactly the state of its config version.
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: MAX_CONNECTION_WAIT_MS,
        timeout: this.#timeoutMs,
      },
    );
  }
}
