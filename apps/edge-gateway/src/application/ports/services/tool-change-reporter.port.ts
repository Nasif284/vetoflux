export interface IToolChange {
  readonly workspaceId: string;
  readonly upstreamId: string;
  readonly toolId: string;
  readonly configVersion: string;
}

export interface IToolChangeReporter {
  /** Called on every sighting; reports each change once per config version. */
  report(change: IToolChange): void;
}
