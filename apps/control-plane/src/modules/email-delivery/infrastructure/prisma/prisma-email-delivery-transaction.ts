import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import type {
  EmailDeliveryRepositories,
  EmailDeliveryTransaction,
} from "../../application/ports/services/email-delivery-transaction.port.ts";
import {
  type OutboundEmailSettings,
  PrismaOutboundEmailRepository,
} from "./repositories/prisma-outbound-email.repository.ts";

const TRANSACTION_TIMEOUT_MS = 20_000;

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
