import type {
  IEmailDeliveryRepositories,
  IEmailDeliveryTransaction,
} from "../../../../src/modules/email-delivery/application/ports/services/email-delivery-transaction.port.ts";
import type { InMemoryOutboundEmailRepository } from "../repositories/in-memory-outbound-email.repository.ts";

export class InMemoryEmailDeliveryTransaction implements IEmailDeliveryTransaction {
  opened = 0;
  readonly #outboundEmails: InMemoryOutboundEmailRepository;

  constructor(outboundEmails: InMemoryOutboundEmailRepository) {
    this.#outboundEmails = outboundEmails;
  }

  async run<T>(work: (repositories: IEmailDeliveryRepositories) => Promise<T>): Promise<T> {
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
