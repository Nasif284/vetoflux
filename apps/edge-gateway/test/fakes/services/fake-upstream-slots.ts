import type {
  ISlotOwner,
  IUpstreamSlots,
} from "../../../src/application/ports/services/upstream-slots.port.ts";

export class FakeUpstreamSlots implements IUpstreamSlots {
  empty = false;
  readonly acquiredFor: ISlotOwner[] = [];
  released = 0;

  /** Slots taken and not given back. */
  get held(): number {
    return this.acquiredFor.length - this.released;
  }

  acquire(owner: ISlotOwner): (() => void) | null {
    if (this.empty) {
      return null;
    }
    this.acquiredFor.push(owner);
    return () => {
      this.released += 1;
    };
  }
}
