import type {
  EmailDeliveryRepositories,
  EmailDeliveryTransaction,
} from "../../../../src/modules/email-delivery/application/ports/services/email-delivery-transaction.port.ts";
import type { InMemoryOutboundEmailRepository } from "../repositories/in-memory-outbound-email.repository.ts";

// Restores the rows when `work` rejects, like a rollback.
export class InMemoryEmailDeliveryTransaction implements EmailDeliveryTransaction {
  /** How many transactions were opened. */
  opened = 0;
  readonly #outboundEmails: InMemoryOutboundEmailRepository;

  constructor(outboundEmails: InMemoryOutboundEmailRepository) {
    this.#outboundEmails = outboundEmails;
  }

  async run<T>(work: (repositories: EmailDeliveryRepositories) => Promise<T>): Promise<T> {
    this.opened += 1;
    const before = this.#outboundEmails.snapshot();
    try {
      return await work({ outboundEmails: this.#outboundEmails });
    } catch (error) {
      this.#outboundEmails.restore(before);
      throw error;
    }
  }
}
