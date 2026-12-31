export interface IToolChanges {
  readonly workspaceId: string;
  readonly upstreamId: string;
  /** Every changed tool of one listed page. */
  readonly toolIds: readonly string[];
  readonly configVersion: string;
}

export interface IToolChangeReporter {
  /** Called on every sighting; writes one line for what is new since the last one. */
  report(changes: IToolChanges): void;
}
