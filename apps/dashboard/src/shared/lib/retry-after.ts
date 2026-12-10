/**
 * Formats a Retry-After duration in seconds as a whole-minute wait message, rounded up.
 */
export function formatRetryAfterMinutes(seconds: number | null): string {
  if (seconds === null || seconds <= 0) {
    return "Try again in 1 minute.";
  }
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes === 1 ? "Try again in 1 minute." : `Try again in ${String(minutes)} minutes.`;
}
