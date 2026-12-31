export interface ISlotOwner {
  readonly workspaceId: string;
  readonly agentId: string;
}

export interface IUpstreamSlots {
  /** The function that gives the slot back, or null when none is left for this owner. */
  acquire(owner: ISlotOwner): (() => void) | null;
}
