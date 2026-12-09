import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import type {
  EmailDeliveryRepositories,
  EmailDeliveryTransaction,
} from "../../application/ports/services/email-delivery-transaction.port.ts";
import {
  type OutboundEmailSettings,
  PrismaOutboundEmailRepository,
} from "./repositories/prisma-outbound-email.repository.ts";

// The send (10-second timeout) happens inside the transaction, so it must outlast it with room
// for the claim and the save. Prisma's default of 5 seconds would roll back a slow send.
const TRANSACTION_TIMEOUT_MS = 20_000;

/**
 * One database transaction per email, on the worker's own login (`s4_system`), so the claimed
 * row stays locked while it is sent. Commits when `work` resolves, rolls back and rethrows when
 * it rejects, which leaves the row queued.
 */
export class PrismaEmailDeliveryTransaction implements EmailDeliveryTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: OutboundEmailSettings;

  constructor(prisma: PrismaClient, settings: OutboundEmailSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  run<T>(work: (repositories: EmailDeliveryRepositories) => Promise<T>): Promise<T> {
    return this.#prisma.$transaction(
      (tx) => work({ outboundEmails: new PrismaOutboundEmailRepository(tx, this.#settings) }),
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }
}
