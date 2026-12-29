import type { OutboxEvent } from "../../../domain/entities/outbox-event.entity.ts";
import type { RelayFailureReason } from "../../../domain/enums/relay-failure-reason.enum.ts";
import type { EventStream } from "../../../domain/value-objects/event-stream.value-object.ts";

export interface IOutboxBacklog {
  pending: number;
  /** Null when every event has been sent. */
  oldestCreatedAt: Date | null;
}

export interface IOutboxEventRepository {
  /** The stream stays locked until the transaction ends; null when no free stream has events. */
  claimNextStream(options: { skip: readonly EventStream[] }): Promise<EventStream | null>;
  /** In commit order, oldest first. */
  loadUnsent(stream: EventStream, limit: number): Promise<OutboxEvent[]>;
  /** Throws eventNotPending when one of the events was already marked as sent. */
  markPublished(eventIds: readonly string[]): Promise<void>;
  /** Adds one attempt; throws eventNotPending when the event was already marked as sent. */
  recordFailure(eventId: string, reason: RelayFailureReason): Promise<void>;
  backlog(): Promise<IOutboxBacklog>;
}
