import {
  Prisma,
  type PrismaClient,
} from "../../../../../generated/prisma/client.ts";
import type {
  IEventRelayRepositories,
  IEventRelayTransaction,
} from "../../../application/ports/services/event-relay-transaction.port.ts";
import { EventRelayErrors } from "../../../domain/errors/event-relay.errors.ts";
import { PrismaOutboxEventRepository } from "../../repositories/prisma-outbox-event.repository.ts";

const MAX_CONNECTION_WAIT_MS = 2_000;
const ROLLBACK_GRACE_MS = 2_000;

export class PrismaEventRelayTransaction implements IEventRelayTransaction {
  readonly #prisma: PrismaClient;
  readonly #timeoutMs: number;

  constructor(prisma: PrismaClient, options: { timeoutMs: number }) {
    this.#prisma = prisma;
    this.#timeoutMs = options.timeoutMs;
  }

  // Prisma's own timeout waits for the rollback, which never returns on a silent connection.
  async run<T>(
    work: (repositories: IEventRelayRepositories) => Promise<T>,
  ): Promise<T> {
    const limitMs =
      MAX_CONNECTION_WAIT_MS + this.#timeoutMs + ROLLBACK_GRACE_MS;
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(EventRelayErrors.transactionTimedOut());
      }, limitMs);
    });
    try {
      return await Promise.race([this.#transaction(work), tooLate]);
    } finally {
      clearTimeout(timer);
    }
  }

  #transaction<T>(
    work: (repositories: IEventRelayRepositories) => Promise<T>,
  ): Promise<T> {
    return this.#prisma.$transaction(
      (tx) => work({ outboxEvents: new PrismaOutboxEventRepository(tx) }),
      {
        // After taking a stream's lock, the next statement must see what another relay just sent.
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: MAX_CONNECTION_WAIT_MS,
        timeout: this.#timeoutMs,
      },
    );
  }
}
