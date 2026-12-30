export interface IRequestOwner {
  readonly workspaceId: string;
  readonly agentId: string;
}

/** Limits what agents may hold open. Each method answers null when nothing is left for the owner. */
export interface IRequestLimits {
  /** Counts one more open request until the returned function is called. */
  openRequest(owner: IRequestOwner): (() => void) | null;
  /** Counts the bytes of a body until the returned function is called. */
  receiveBody(owner: IRequestOwner, bytes: number): (() => void) | null;
}
