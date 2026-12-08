import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startShutdownDeadline } from "./shutdown-deadline.ts";

describe("startShutdownDeadline", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not call onExpired before the grace period has passed", () => {
    const onExpired = vi.fn();
    startShutdownDeadline(1_000, onExpired);

    vi.advanceTimersByTime(999);

    expect(onExpired).not.toHaveBeenCalled();
  });

  it("calls onExpired exactly once after the grace period", () => {
    const onExpired = vi.fn();
    startShutdownDeadline(1_000, onExpired);

    vi.advanceTimersByTime(1_000);
    vi.advanceTimersByTime(60_000);

    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it("never calls onExpired once cancelled", () => {
    const onExpired = vi.fn();
    const deadline = startShutdownDeadline(1_000, onExpired);

    deadline.cancel();
    vi.advanceTimersByTime(60_000);

    expect(onExpired).not.toHaveBeenCalled();
  });

  it("can be cancelled twice without error", () => {
    const deadline = startShutdownDeadline(1_000, vi.fn());

    deadline.cancel();

    expect(() => {
      deadline.cancel();
    }).not.toThrow();
  });

  it("does not keep the process alive while it waits", () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");

    startShutdownDeadline(1_000, vi.fn());

    // Security: a pending deadline must never be the reason a clean shutdown hangs.
    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
    const handle: unknown = setTimeoutSpy.mock.results[0]?.value;
    expect(handle).toHaveProperty("hasRef");
    expect((handle as { hasRef(): boolean }).hasRef()).toBe(false);
  });
});
