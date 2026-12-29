import type {
  IOutboxBacklog,
  IOutboxEventRepository,
} from "../../../../src/modules/event-relay/application/ports/repositories/outbox-event.repository.port.ts";
import { OutboxEvent } from "../../../../src/modules/event-relay/domain/entities/outbox-event.entity.ts";
import type { RelayFailureReason } from "../../../../src/modules/event-relay/domain/enums/relay-failure-reason.enum.ts";
import { EventRelayErrors } from "../../../../src/modules/event-relay/domain/errors/event-relay.errors.ts";
import type { EventStream } from "../../../../src/modules/event-relay/domain/value-objects/event-stream.value-object.ts";

export interface IOutboxRow {
  seq: number;
  id: string;
  stream: EventStream;
  eventType: string;
  schemaVersion: number;
  payload: Uint8Array;
  createdAt: Date;
  publishedAt: Date | null;
  attempts: number;
  lastError: RelayFailureReason | null;
}

export interface INewOutboxRow {
  stream: EventStream;
  createdAt: Date;
  attempts?: number;
}

export class InMemoryOutboxEventRepository implements IOutboxEventRepository {
  readonly loadLimits: number[] = [];
  #rows: IOutboxRow[] = [];
  readonly #claimed = new Set<string>();
  readonly #lockedElsewhere = new Set<string>();
  #afterNextClaim: (() => void) | null = null;
  #markPublishedError: Error | null = null;
  #recordFailureError: Error | null = null;

  add(input: INewOutboxRow): IOutboxRow {
    const seq = this.#rows.length + 1;
    const row: IOutboxRow = {
      seq,
      id: `0193a5e4-7b1c-7d2e-8f3a-${seq.toString(16).padStart(12, "0")}`,
      stream: input.stream,
      eventType: "key.revoked",
      schemaVersion: 1,
      payload: new Uint8Array([seq % 256]),
      createdAt: input.createdAt,
      publishedAt: null,
      attempts: input.attempts ?? 0,
      lastError: null,
    };
    this.#rows.push(row);
    return { ...row };
  }

  row(id: string): IOutboxRow {
    return { ...this.#find(id) };
  }

  /** Another relay holds the stream's lock. */
  lockElsewhere(stream: EventStream): void {
    this.#lockedElsewhere.add(stream.key);
  }

  afterNextClaim(callback: () => void): void {
    this.#afterNextClaim = callback;
  }

  /** Another relay sends every row of the stream. */
  publishElsewhere(stream: EventStream): void {
    for (const row of this.#unsent(stream)) {
      row.publishedAt = new Date(row.createdAt.getTime());
    }
  }

  failNextMarkPublished(error: Error): void {
    this.#markPublishedError = error;
  }

  failNextRecordFailure(error: Error): void {
    this.#recordFailureError = error;
  }

  releaseClaims(): void {
    this.#claimed.clear();
  }

  /** Returns a function that puts the rows back, like a rollback. */
  save(): () => void {
    const before = this.#rows.map((row) => ({ ...row }));
    return () => {
      this.#rows = before;
    };
  }

  claimNextStream(options: { skip: readonly EventStream[] }): Promise<EventStream | null> {
    const row = this.#rows.find(
      (candidate) =>
        candidate.publishedAt === null &&
        !this.#lockedElsewhere.has(candidate.stream.key) &&
        !options.skip.some((skipped) => skipped.equals(candidate.stream)),
    );
    if (row === undefined) {
      return Promise.resolve(null);
    }
    this.#claimed.add(row.stream.key);
    this.#afterNextClaim?.();
    this.#afterNextClaim = null;
    return Promise.resolve(row.stream);
  }

  loadUnsent(stream: EventStream, limit: number): Promise<OutboxEvent[]> {
    // The real relay must hold the stream's lock before it reads the rows.
    if (!this.#claimed.has(stream.key)) {
      return Promise.reject(new Error("the stream was not claimed"));
    }
    this.loadLimits.push(limit);
    const events = this.#unsent(stream)
      .slice(0, limit)
      .map((row) =>
        OutboxEvent.restore({
          id: row.id,
          stream: row.stream,
          eventType: row.eventType,
          schemaVersion: row.schemaVersion,
          payload: row.payload,
          createdAt: row.createdAt,
          attempts: row.attempts,
        }),
      );
    return Promise.resolve(events);
  }

  markPublished(eventIds: readonly string[]): Promise<void> {
    const error = this.#markPublishedError;
    if (error !== null) {
      this.#markPublishedError = null;
      return Promise.reject(error);
    }
    const rows = eventIds.map((id) => this.#find(id));
    if (rows.some((row) => row.publishedAt !== null)) {
      return Promise.reject(EventRelayErrors.eventNotPending());
    }
    for (const row of rows) {
      row.publishedAt = new Date(row.createdAt.getTime());
    }
    return Promise.resolve();
  }

  recordFailure(eventId: string, reason: RelayFailureReason): Promise<void> {
    const error = this.#recordFailureError;
    if (error !== null) {
      this.#recordFailureError = null;
      return Promise.reject(error);
    }
    const row = this.#find(eventId);
    if (row.publishedAt !== null) {
      return Promise.reject(EventRelayErrors.eventNotPending());
    }
    row.attempts += 1;
    row.lastError = reason;
    return Promise.resolve();
  }

  backlog(): Promise<IOutboxBacklog> {
    const unsent = this.#rows.filter((row) => row.publishedAt === null);
    const oldest = unsent.reduce<Date | null>(
      (found, row) => (found === null || row.createdAt < found ? row.createdAt : found),
      null,
    );
    return Promise.resolve({ pending: unsent.length, oldestCreatedAt: oldest });
  }

  #unsent(stream: EventStream): IOutboxRow[] {
    return this.#rows.filter((row) => row.publishedAt === null && row.stream.equals(stream));
  }

  #find(id: string): IOutboxRow {
    const row = this.#rows.find((candidate) => candidate.id === id);
    if (row === undefined) {
      throw new Error("no such outbox row in the fake");
    }
    return row;
  }
}
