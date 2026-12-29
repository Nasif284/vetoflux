import type {
  IEventRelayRepositories,
  IEventRelayTransaction,
} from "../../../../src/modules/event-relay/application/ports/services/event-relay-transaction.port.ts";
import type { InMemoryOutboxEventRepository } from "../repositories/in-memory-outbox-event.repository.ts";

/** Restores the rows when the work throws, like a rollback; releases stream locks at the end. */
export class InMemoryEventRelayTransaction implements IEventRelayTransaction {
  readonly #outboxEvents: InMemoryOutboxEventRepository;

  constructor(outboxEvents: InMemoryOutboxEventRepository) {
    this.#outboxEvents = outboxEvents;
  }

  async run<T>(work: (repositories: IEventRelayRepositories) => Promise<T>): Promise<T> {
    const rollBack = this.#outboxEvents.save();
    try {
      return await work({ outboxEvents: this.#outboxEvents });
    } catch (error) {
      rollBack();
      throw error;
    } finally {
      this.#outboxEvents.releaseClaims();
    }
  }
}
