export function oneOf<T extends string>(allowed: readonly T[], raw: string, column: string): T {
  const found = allowed.find((value) => value === raw);
  if (found === undefined) {
    throw new Error(`Unknown ${column} value.`);
  }
  return found;
}
