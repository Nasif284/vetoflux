export const EMAIL_MAX_ATTEMPTS = 8;

const FIRST_DELAY_MS = 60 * 1000;

/** Backoff for email sends: 1 minute after the first failed attempt, doubling up to 64 minutes. */
export class RetryPolicy {
  /** Next delay after `attempts` sends (failed one included), or null when none is left. */
  nextAttemptAt(attempts: number, now: Date): Date | null {
    if (!Number.isInteger(attempts) || attempts < 1) {
      throw new Error("Attempts must be a whole number of at least 1.");
    }
    if (attempts >= EMAIL_MAX_ATTEMPTS) {
      return null;
    }
    const delayMs = FIRST_DELAY_MS * 2 ** (attempts - 1);
    return new Date(now.getTime() + delayMs);
  }
}
