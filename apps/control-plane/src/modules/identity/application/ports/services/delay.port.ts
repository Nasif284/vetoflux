export interface Delay {
  /** Resolves at `deadline`, or at once when it has already passed. */
  until(deadline: Date): Promise<void>;
}
