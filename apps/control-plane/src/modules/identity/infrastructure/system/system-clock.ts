import type { Clock } from "../../application/ports/clock.ts";

/** The real time. A new Date each call, so a caller that changes one cannot affect another. */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
