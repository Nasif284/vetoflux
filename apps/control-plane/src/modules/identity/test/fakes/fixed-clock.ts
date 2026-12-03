import type { Clock } from "../../application/ports/clock.ts";

/** A clock that moves only when the test says so. Dates are copied in and out. */
export class FixedClock implements Clock {
  #now: Date;

  constructor(start: Date) {
    this.#now = new Date(start);
  }

  now(): Date {
    return new Date(this.#now);
  }

  set(date: Date): void {
    this.#now = new Date(date);
  }

  advance(ms: number): void {
    this.#now = new Date(this.#now.getTime() + ms);
  }
}
