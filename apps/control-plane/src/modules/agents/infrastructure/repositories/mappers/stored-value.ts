export function oneOf<T extends string>(allowed: readonly T[], raw: string, column: string): T {
  const found = allowed.find((value) => value === raw);
  if (found === undefined) {
    throw new Error(`Unknown ${column} value.`);
  }
  return found;
}

export function safeNumber(raw: bigint | null, column: string): number | null {
  if (raw === null) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${column} is too large.`);
  }
  return value;
}
