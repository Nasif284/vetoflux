import type { RelayFailureReason } from "../../../domain/enums/relay-failure-reason.enum.ts";
import type { EventStream } from "../../../domain/value-objects/event-stream.value-object.ts";

export interface IRelayOutboxEventsInput {
  skip: readonly EventStream[];
  /** Once aborted, the event being sent is finished and stamped, and no other is started. */
  signal?: AbortSignal;
}

export interface IRelayedEvents {
  outcome: "handled";
  stream: EventStream;
  sent: number;
  /** How long the oldest event sent in this run had waited; null when none was sent. */
  waitedMs: number | null;
}

export interface IFailedRelay {
  outcome: "failed";
  stream: EventStream;
  /** Events of the stream acknowledged before the failure. */
  sent: number;
  eventId: string;
  reason: RelayFailureReason;
  /** Failed tries of this event, this one included. */
  attempts: number;
}

export type RelayOutboxEventsResult = { outcome: "nothing_due" } | IRelayedEvents | IFailedRelay;

export interface IRelayOutboxEvents {
  execute(input: IRelayOutboxEventsInput): Promise<RelayOutboxEventsResult>;
}

export const RELAY_OUTBOX_EVENTS = Symbol("RelayOutboxEvents");
