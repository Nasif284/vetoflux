import type {
  IConnectionCaller,
  IConnectionSlots,
} from "../../../../src/modules/upstreams/application/ports/services/connection-slots.port.ts";

export class FakeConnectionSlots implements IConnectionSlots {
  isFull = false;
  held: IConnectionCaller[] = [];

  acquire(caller: IConnectionCaller): (() => void) | null {
    if (this.isFull) {
      return null;
    }
    this.held.push(caller);
    return () => {
      this.held = this.held.filter((entry) => entry !== caller);
    };
  }
}
