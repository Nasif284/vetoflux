export interface IMeasureOutboxBacklogResult {
  pending: number;
  /** Null when every event has been sent. */
  oldestUnsentAgeMs: number | null;
}

export interface IMeasureOutboxBacklog {
  execute(): Promise<IMeasureOutboxBacklogResult>;
}

export const MEASURE_OUTBOX_BACKLOG = Symbol("MeasureOutboxBacklog");
