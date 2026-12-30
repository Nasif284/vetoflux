import type { IUpstreamSlots } from "../../../src/application/ports/services/upstream-slots.port.ts";

export class FakeUpstreamSlots implements IUpstreamSlots {
  empty = false;
  readonly acquiredFor: string[] = [];
  released = 0;

  /** Slots taken and not given back. */
  get held(): number {
    return this.acquiredFor.length - this.released;
  }

  acquire(agentId: string): (() => void) | null {
    if (this.empty) {
      return null;
    }
    this.acquiredFor.push(agentId);
    return () => {
      this.released += 1;
    };
  }
}
