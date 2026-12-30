import type { IClock } from "../../../application/ports/services/clock.port.ts";

export class SystemClock implements IClock {
  now(): Date {
    return new Date();
  }
}
