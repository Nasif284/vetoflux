export interface IAnswerOwner {
  readonly workspaceId: string;
  readonly agentId: string;
}

/** Counts the memory that answers take, from the first upstream byte until they are sent. */
export interface IAnswerBytes {
  /** The function that gives bytes from an upstream back, or null when they do not fit. */
  receive(owner: IAnswerOwner, bytes: number): (() => void) | null;
  /** Counts a finished answer, which is in memory already and so is never refused. */
  hold(owner: IAnswerOwner, bytes: number): () => void;
}
