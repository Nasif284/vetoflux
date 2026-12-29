import type {
  EncodeEnvelopeResult,
  IEnvelopeEncoder,
} from "../../../../src/modules/event-relay/application/ports/services/envelope-encoder.port.ts";
import type { OutboxEvent } from "../../../../src/modules/event-relay/domain/entities/outbox-event.entity.ts";
import type { RelayFailureReason } from "../../../../src/modules/event-relay/domain/enums/relay-failure-reason.enum.ts";

export class FakeEnvelopeEncoder implements IEnvelopeEncoder {
  readonly producedAt: Date[] = [];
  readonly #failures = new Map<string, RelayFailureReason>();

  failFor(eventId: string, reason: RelayFailureReason): void {
    this.#failures.set(eventId, reason);
  }

  encode(event: OutboxEvent, producedAt: Date): EncodeEnvelopeResult {
    this.producedAt.push(producedAt);
    const reason = this.#failures.get(event.id);
    if (reason !== undefined) {
      return { outcome: "failed", reason };
    }
    return { outcome: "encoded", value: new TextEncoder().encode(event.id) };
  }
}
