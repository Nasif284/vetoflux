export interface IUpstreamSlots {
  /** The function that gives the slot back, or null when the agent or the process has none left. */
  acquire(agentId: string): (() => void) | null;
}
