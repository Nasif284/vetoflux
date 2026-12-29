import type { IOutboxEventRepository } from "../repositories/outbox-event.repository.port.ts";

export interface IEventRelayRepositories {
  outboxEvents: IOutboxEventRepository;
}

export interface IEventRelayTransaction {
  /** A stream claimed inside stays locked until the end; a throw undoes every mark. */
  run<T>(work: (repositories: IEventRelayRepositories) => Promise<T>): Promise<T>;
}
