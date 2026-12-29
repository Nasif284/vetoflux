import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type {
  IEmailDeliveryRepositories,
  IEmailDeliveryTransaction,
} from "../../../application/ports/services/email-delivery-transaction.port.ts";
import {
  type IOutboundEmailSettings,
  PrismaOutboundEmailRepository,
} from "../prisma-outbound-email.repository.ts";

const TRANSACTION_TIMEOUT_MS = 20_000;

export class PrismaEmailDeliveryTransaction implements IEmailDeliveryTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IOutboundEmailSettings;

  constructor(prisma: PrismaClient, settings: IOutboundEmailSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  run<T>(work: (repositories: IEmailDeliveryRepositories) => Promise<T>): Promise<T> {
    return this.#prisma.$transaction(
      (tx) => work({ outboundEmails: new PrismaOutboundEmailRepository(tx, this.#settings) }),
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }
}
