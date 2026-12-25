import type {
  ConnectionCaller,
  ConnectionSlots,
} from "../../application/ports/services/connection-slots.port.ts";

export interface ConnectionSlotLimits {
  perWorkspace: number;
  perUser: number;
  total: number;
}

/** Counts in memory, so each process has its own limits. */
export class InProcessConnectionSlots implements ConnectionSlots {
  readonly #limits: ConnectionSlotLimits;
  readonly #running = new Set<ConnectionCaller>();

  constructor(limits: ConnectionSlotLimits) {
    this.#limits = limits;
  }

  acquire({ workspaceId, userId }: ConnectionCaller): (() => void) | null {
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
