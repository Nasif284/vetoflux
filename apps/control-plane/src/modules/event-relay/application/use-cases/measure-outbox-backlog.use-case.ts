import type { IClock } from "../ports/services/clock.port.ts";
import type { IEventRelayTransaction } from "../ports/services/event-relay-transaction.port.ts";
import type {
  IMeasureOutboxBacklog,
  IMeasureOutboxBacklogResult,
} from "../ports/use-cases/measure-outbox-backlog.use-case.port.ts";

export class MeasureOutboxBacklogUseCase implements IMeasureOutboxBacklog {
  readonly #transaction: IEventRelayTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IEventRelayTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(): Promise<IMeasureOutboxBacklogResult> {
    const { pending, oldestCreatedAt } = await this.#transaction.run(({ outboxEvents }) =>
      outboxEvents.backlog(),
    );
    const oldestUnsentAgeMs =
      oldestCreatedAt === null
        ? null
        : Math.max(0, this.#clock.now().getTime() - oldestCreatedAt.getTime());
    return { pending, oldestUnsentAgeMs };
  }
}
