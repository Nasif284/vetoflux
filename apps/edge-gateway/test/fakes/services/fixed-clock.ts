import type { IClock } from "../../../src/application/ports/services/clock.port.ts";

export class FixedClock implements IClock {
  #now: number;

  constructor(start: Date) {
    this.#now = start.getTime();
  }

  now(): Date {
    return new Date(this.#now);
  }

  advance(ms: number): void {
    this.#now += ms;
  }
}
