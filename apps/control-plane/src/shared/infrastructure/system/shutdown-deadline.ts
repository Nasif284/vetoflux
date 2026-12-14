/** Calls `onExpired` once after `graceMs` unless cancelled; unref'd, so it never holds Node. */
export function startShutdownDeadline(graceMs: number, onExpired: () => void): { cancel(): void } {
  const timer = setTimeout(onExpired, graceMs);
  timer.unref();
  return {
    cancel: () => {
      clearTimeout(timer);
    },
  };
}
