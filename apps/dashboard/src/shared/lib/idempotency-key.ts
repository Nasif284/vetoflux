export interface IIdempotencyKeyTracker {
  keyFor(values: unknown): string;
  reset(): void;
}

export function createIdempotencyKeyTracker(): IIdempotencyKeyTracker {
  let lastFingerprint: string | null = null;
  let currentKey: string | null = null;

  return {
    keyFor(values: unknown): string {
      const fingerprint = JSON.stringify(values);
      if (currentKey === null || lastFingerprint !== fingerprint) {
        lastFingerprint = fingerprint;
        currentKey = crypto.randomUUID();
      }
      return currentKey;
    },
    reset(): void {
      lastFingerprint = null;
      currentKey = null;
    },
  };
}
