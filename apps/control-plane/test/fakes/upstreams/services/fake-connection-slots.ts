import type {
  ConnectionCaller,
  ConnectionSlots,
} from "../../../../src/modules/upstreams/application/ports/services/connection-slots.port.ts";

export class FakeConnectionSlots implements ConnectionSlots {
  isFull = false;
  held: ConnectionCaller[] = [];

  acquire(caller: ConnectionCaller): (() => void) | null {
    if (this.isFull) {
      return null;
    }
    this.held.push(caller);
    return () => {
      this.held = this.held.filter((entry) => entry !== caller);
    };
  }
}
