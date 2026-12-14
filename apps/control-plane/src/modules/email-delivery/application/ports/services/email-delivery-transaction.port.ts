import type { OutboundEmailRepository } from "../repositories/outbound-email.repository.port.ts";

/** The repositories for delivering one email, bound to one open transaction. */
export interface EmailDeliveryRepositories {
  outboundEmails: OutboundEmailRepository;
}

export interface EmailDeliveryTransaction {
  /** Runs `work` in one transaction as the worker login; a rejection leaves the row queued. */
  run<T>(work: (repositories: EmailDeliveryRepositories) => Promise<T>): Promise<T>;
}
