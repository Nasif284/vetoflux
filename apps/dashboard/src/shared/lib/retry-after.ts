/**
 * Converts a Retry-After header value in seconds into whole minutes, rounded up.
 * Returns null when no positive wait duration was provided.
 */
export function retryAfterMinutes(seconds: number | null): number | null {
  if (seconds === null || seconds <= 0) {
    return null;
  }
  return Math.max(1, Math.ceil(seconds / 60));
}
