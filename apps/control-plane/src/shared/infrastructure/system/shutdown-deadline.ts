/**
 * Calls `onExpired` once, `graceMs` after the call, unless cancelled. The timer is unref'd: it
 * never keeps the process alive, so it only fires if something else is still holding it open.
 */
export function startShutdownDeadline(graceMs: number, onExpired: () => void): { cancel(): void } {
  const timer = setTimeout(onExpired, graceMs);
  timer.unref();
  return {
    cancel: () => {
      clearTimeout(timer);
    },
  };
}
