import type { OutboundEmailRepository } from "../repositories/outbound-email.repository.port.ts";

export interface EmailDeliveryRepositories {
  outboundEmails: OutboundEmailRepository;
}

export interface EmailDeliveryTransaction {
  run<T>(work: (repositories: EmailDeliveryRepositories) => Promise<T>): Promise<T>;
}
