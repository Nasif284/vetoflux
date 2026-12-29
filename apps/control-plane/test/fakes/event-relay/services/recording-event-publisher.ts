import type {
  IEventMessage,
  IEventPublisher,
  PublishEventResult,
} from "../../../../src/modules/event-relay/application/ports/services/event-publisher.port.ts";
import type { RelayFailureReason } from "../../../../src/modules/event-relay/domain/enums/relay-failure-reason.enum.ts";

/** Records the order of sends. The message value is read as text: FakeEnvelopeEncoder puts the id. */
export class RecordingEventPublisher implements IEventPublisher {
  /** Ids in the order publish was called. */
  readonly attemptedIds: string[] = [];
  /** Ids in the order they were acknowledged. */
  readonly acknowledgedIds: string[] = [];
  readonly messages: IEventMessage[] = [];
  onPublish: () => void = () => undefined;
  readonly #failures = new Map<number, RelayFailureReason>();
  #held: Promise<void> | null = null;

  /** Fails the nth call of publish, counted from 1. */
  failAt(call: number, reason: RelayFailureReason): void {
    this.#failures.set(call, reason);
  }

  /** Holds the next acknowledgement open until the returned function is called. */
  holdNext(): () => void {
    let release: () => void = () => undefined;
    this.#held = new Promise<void>((resolve) => {
      release = resolve;
    });
    return () => {
      release();
    };
  }

  async publish(message: IEventMessage): Promise<PublishEventResult> {
    const id = new TextDecoder().decode(message.value);
    this.messages.push(message);
    this.attemptedIds.push(id);
    const call = this.attemptedIds.length;
    const held = this.#held;
    this.#held = null;
    if (held !== null) {
      await held;
    }
    this.onPublish();
    const reason = this.#failures.get(call);
    if (reason !== undefined) {
      return { outcome: "failed", reason };
    }
    this.acknowledgedIds.push(id);
    return { outcome: "sent" };
  }
}
