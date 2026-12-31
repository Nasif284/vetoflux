const MAX_UNCONFIRMED_MS = 10_000;
const MAX_KEY_LOOKUP_AGE_MS = 5_000;
const MAX_OLD_CONFIG_MS = 60_000;

/** How long the gateway may trust what it holds in memory. See docs/specs/s1-mcp-proxy.md §4.2. */
export const ConfigFreshness = {
  /** False when Redis last confirmed the config over 10 seconds ago. */
  isConfirmed(confirmedAt: Date, now: Date): boolean {
    const age = ageMs(confirmedAt, now);
    return age >= 0 && age <= MAX_UNCONFIRMED_MS;
  },

  /** False from 60 seconds after a newer version first failed to load; null means none failed. */
  mayKeepOldConfig(newerFailedSince: Date | null, now: Date): boolean {
    const age = ageMs(newerFailedSince ?? now, now);
    return age >= 0 && age < MAX_OLD_CONFIG_MS;
  },

  isKeyLookupFresh(readAt: Date, now: Date): boolean {
    const age = ageMs(readAt, now);
    return age >= 0 && age <= MAX_KEY_LOOKUP_AGE_MS;
  },
} as const;

// Security: negative (the clock went back) and NaN (an invalid date) must both count as stale.
function ageMs(from: Date, now: Date): number {
  return now.getTime() - from.getTime();
}
