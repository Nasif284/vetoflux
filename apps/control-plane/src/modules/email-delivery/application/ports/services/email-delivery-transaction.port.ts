import type { OutboundEmailRepository } from "../repositories/outbound-email.repository.port.ts";

/** The repositories for delivering one email, bound to one open transaction. */
export interface EmailDeliveryRepositories {
  outboundEmails: OutboundEmailRepository;
}

export interface EmailDeliveryTransaction {
  /**
   * Runs `work` in one database transaction as the worker's own login. Commits when `work`
   * resolves; rolls back and rethrows when it rejects, which leaves a claimed email queued.
   */
  run<T>(work: (repositories: EmailDeliveryRepositories) => Promise<T>): Promise<T>;
}
