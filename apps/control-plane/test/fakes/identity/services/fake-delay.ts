import type { Delay } from "../../../../src/modules/identity/application/ports/services/delay.port.ts";

export class FakeDelay implements Delay {
  readonly deadlines: Date[] = [];

  until(deadline: Date): Promise<void> {
    this.deadlines.push(new Date(deadline.getTime()));
    return Promise.resolve();
  }
}
