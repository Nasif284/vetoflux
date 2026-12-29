import type {
  IConnectionCaller,
  IConnectionSlots,
} from "../../application/ports/services/connection-slots.port.ts";

export interface IConnectionSlotLimits {
  perWorkspace: number;
  perUser: number;
  total: number;
}

/** Counts in memory, so each process has its own limits. */
export class InProcessConnectionSlots implements IConnectionSlots {
  readonly #limits: IConnectionSlotLimits;
  readonly #running = new Set<IConnectionCaller>();

  constructor(limits: IConnectionSlotLimits) {
    this.#limits = limits;
  }

  acquire({ workspaceId, userId }: IConnectionCaller): (() => void) | null {
    const running = [...this.#running];
    const inWorkspace = running.filter((call) => call.workspaceId.equals(workspaceId));
    const byUser = running.filter((call) => call.userId.equals(userId));
    if (
      running.length >= this.#limits.total ||
      inWorkspace.length >= this.#limits.perWorkspace ||
      byUser.length >= this.#limits.perUser
    ) {
      return null;
    }
    // A new object for each call, so releasing twice cannot free another call's slot.
    const call = { workspaceId, userId };
    this.#running.add(call);
    return () => {
      this.#running.delete(call);
    };
  }
}
