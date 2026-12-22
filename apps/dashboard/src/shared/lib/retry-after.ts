export function retryAfterMinutes(seconds: number | null): number | null {
  if (seconds === null || seconds <= 0) {
    return null;
  }
  return Math.max(1, Math.ceil(seconds / 60));
}
