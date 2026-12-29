import type { RelayFailureReason } from "../../../domain/enums/relay-failure-reason.enum.ts";
import type { EventStream } from "../../../domain/value-objects/event-stream.value-object.ts";

export interface IEventMessage {
  stream: EventStream;
  eventType: string;
  schemaVersion: number;
  value: Uint8Array;
}

export type PublishEventResult =
  { outcome: "sent" } | { outcome: "failed"; reason: RelayFailureReason };

export interface IEventPublisher {
  /** Resolves with "sent" only once the broker has acknowledged the message. */
  publish(message: IEventMessage): Promise<PublishEventResult>;
}
