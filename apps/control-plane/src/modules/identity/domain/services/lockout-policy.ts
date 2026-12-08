const MILLISECONDS_PER_MINUTE = 60_000;

export interface LockoutPolicyOptions {
  maxFailures?: number;
  lockMinutes?: number;
}

export class LockoutPolicy {
  readonly maxFailures: number;
  readonly lockMinutes: number;

  // Security: the lock is time-bound (spec Q11), so an attacker who fails logins on purpose can
  // only lock a victim out for a while, never for good.
  constructor(options: LockoutPolicyOptions = {}) {
    this.maxFailures = options.maxFailures ?? 5;
    this.lockMinutes = options.lockMinutes ?? 15;
  }

  shouldLock(failedLoginCount: number): boolean {
    return failedLoginCount >= this.maxFailures;
  }

  lockedUntil(now: Date): Date {
    return new Date(now.getTime() + this.lockMinutes * MILLISECONDS_PER_MINUTE);
  }
}
