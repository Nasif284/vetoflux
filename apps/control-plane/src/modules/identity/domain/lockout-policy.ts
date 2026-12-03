/** How many wrong passwords lock an account, and for how long. */
export interface LockoutPolicy {
  readonly maxFailedLogins: number;
  readonly lockoutMs: number;
}

// 5 failures from the db doc ("Lockout after 5"); 15 minutes from spec s4-sign-in Q9.
// Time-limited on purpose: a permanent lock would let anyone lock a victim out for good.
// Frozen so no code can loosen it at runtime.
export const LOCKOUT_POLICY: LockoutPolicy = Object.freeze({
  maxFailedLogins: 5,
  lockoutMs: 15 * 60 * 1000,
});
