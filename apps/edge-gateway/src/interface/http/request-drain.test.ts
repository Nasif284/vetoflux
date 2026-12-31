import { setImmediate as nextTurn } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { RequestDrain } from "./request-drain.ts";

async function isSettled(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  void promise.then(() => {
    settled = true;
  });
  await nextTurn();
  return settled;
}

describe("RequestDrain", () => {
  it("is draining only after begin()", () => {
    const drain = new RequestDrain();

    expect(drain.isDraining).toBe(false);
    drain.begin();
    expect(drain.isDraining).toBe(true);
  });

  it.each([false, true])("is idle at once with no open request (begun: %s)", async (begun) => {
    const drain = new RequestDrain();
    if (begun) {
      drain.begin();
    }

    await expect(isSettled(drain.whenIdle())).resolves.toBe(true);
  });

  it.each([false, true])(
    "is idle only when the last open request leaves (begun: %s)",
    async (begun) => {
      const drain = new RequestDrain();
      drain.enter();
      drain.enter();
      if (begun) {
        drain.begin();
      }
      const idle = drain.whenIdle();

      await expect(isSettled(idle)).resolves.toBe(false);
      drain.leave();
      await expect(isSettled(idle)).resolves.toBe(false);
      drain.leave();
      await expect(isSettled(idle)).resolves.toBe(true);
    },
  );

  it("resolves every waiter", async () => {
    const drain = new RequestDrain();
    drain.enter();
    const waiters = Promise.all([drain.whenIdle(), drain.whenIdle(), drain.whenIdle()]);

    drain.leave();

    await expect(isSettled(waiters)).resolves.toBe(true);
  });

  it("waits again for a request that entered after it was idle", async () => {
    const drain = new RequestDrain();
    drain.enter();
    drain.leave();
    drain.enter();

    await expect(isSettled(drain.whenIdle())).resolves.toBe(false);
  });
});
