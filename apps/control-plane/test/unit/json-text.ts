/** `JSON.stringify` for leak checks: a bigint is written as its digits instead of throwing. */
export function jsonText(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}
