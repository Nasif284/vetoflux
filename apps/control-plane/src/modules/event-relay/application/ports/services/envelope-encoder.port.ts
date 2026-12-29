import type { OutboxEvent } from "../../../domain/entities/outbox-event.entity.ts";
import type { RelayFailureReason } from "../../../domain/enums/relay-failure-reason.enum.ts";

export type EncodeEnvelopeResult =
  { outcome: "encoded"; value: Uint8Array } | { outcome: "failed"; reason: RelayFailureReason };

export interface IEnvelopeEncoder {
  /** Never throws for a bad event: the reason says why it cannot be sent. */
  encode(event: OutboxEvent, producedAt: Date): EncodeEnvelopeResult;
}
