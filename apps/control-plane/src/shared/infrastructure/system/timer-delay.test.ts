import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimerDelay } from "./timer-delay.ts";

describe("TimerDelay", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00.000Z") });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves only once the deadline is reached", async () => {
    let done = false;
    const waiting = new TimerDelay().until(new Date("2026-12-22T10:00:00.400Z")).then(() => {
      done = true;
    });

    await vi.advanceTimersByTimeAsync(399);
    expect(done).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(done).toBe(true);
  });

  it("resolves at once for a deadline in the past or now", async () => {
    await expect(
      new TimerDelay().until(new Date("2026-12-22T09:59:59.000Z")),
    ).resolves.toBeUndefined();
    await expect(
      new TimerDelay().until(new Date("2026-12-22T10:00:00.000Z")),
    ).resolves.toBeUndefined();
  });
});
