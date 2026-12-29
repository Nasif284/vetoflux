import type { IOutboundEmailRepository } from "../repositories/outbound-email.repository.port.ts";

export interface IEmailDeliveryRepositories {
  outboundEmails: IOutboundEmailRepository;
}

export interface IEmailDeliveryTransaction {
  run<T>(work: (repositories: IEmailDeliveryRepositories) => Promise<T>): Promise<T>;
}
