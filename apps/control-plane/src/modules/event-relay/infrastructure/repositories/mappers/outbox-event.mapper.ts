import { OutboxEvent } from "../../../domain/entities/outbox-event.entity.ts";
import type { EventStream } from "../../../domain/value-objects/event-stream.value-object.ts";

export interface IOutboxEventRow {
  id: string;
  eventType: string;
  schemaVersion: number;
  payload: Uint8Array;
  createdAt: Date;
  attempts: number;
}

export function toOutboxEvent(
  row: IOutboxEventRow,
  stream: EventStream,
): OutboxEvent {
  return OutboxEvent.restore({
    id: row.id,
    stream,
    eventType: row.eventType,
    schemaVersion: row.schemaVersion,
    payload: row.payload,
    createdAt: row.createdAt,
    attempts: row.attempts,
  });
}
