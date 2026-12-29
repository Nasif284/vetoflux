import type { EventStream } from "../value-objects/event-stream.value-object.ts";

export interface IRestoreOutboxEventInput {
  id: string;
  stream: EventStream;
  eventType: string;
  schemaVersion: number;
  payload: Uint8Array;
  createdAt: Date;
  attempts: number;
}

export class OutboxEvent {
  readonly #state: IRestoreOutboxEventInput;

  private constructor(state: IRestoreOutboxEventInput) {
    this.#state = state;
  }

  static restore(input: IRestoreOutboxEventInput): OutboxEvent {
    return new OutboxEvent({
      ...input,
      payload: Uint8Array.from(input.payload),
      createdAt: new Date(input.createdAt.getTime()),
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get stream(): EventStream {
    return this.#state.stream;
  }

  get eventType(): string {
    return this.#state.eventType;
  }

  get schemaVersion(): number {
    return this.#state.schemaVersion;
  }

  get payload(): Uint8Array {
    return Uint8Array.from(this.#state.payload);
  }

  get createdAt(): Date {
    return new Date(this.#state.createdAt.getTime());
  }

  get attempts(): number {
    return this.#state.attempts;
  }
}
