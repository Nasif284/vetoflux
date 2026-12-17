const MILLISECONDS_PER_MINUTE = 60_000;

export interface LockoutPolicyOptions {
  maxFailures?: number;
  lockMinutes?: number;
}

export class LockoutPolicy {
  readonly maxFailures: number;
  readonly lockMinutes: number;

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
