const INDENT = "  ";
const MAX_DEPTH = 500;
const MAX_LENGTH = 4_000_000;

class CannotPrintError extends Error {}

/** Sorted keys and 2 spaces, so equal content looks equal; null when too deep or too long. */
export function printJson(value: unknown): string | null {
  let length = 0;

  function count(text: string): string {
    length += text.length;
    if (length > MAX_LENGTH) {
      throw new CannotPrintError();
    }
    return text;
  }

  function printItems(open: string, items: readonly string[], close: string, depth: number) {
    if (items.length === 0) {
      return open + close;
    }
    const outer = INDENT.repeat(depth);
    const inner = outer + INDENT;
    return count(`${open}\n${inner}${items.join(`,\n${inner}`)}\n${outer}${close}`);
  }

  function print(item: unknown, depth: number): string {
    if (depth > MAX_DEPTH) {
      throw new CannotPrintError();
    }
    if (Array.isArray(item)) {
      const items = item.map((child) => print(child, depth + 1));
      return printItems("[", items, "]", depth);
    }
    if (typeof item === "object" && item !== null) {
      // Printed from the entries and not from a sorted copy: a copy would lose a `__proto__` key.
      const entries = Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1));
      const items = entries.map(
        ([key, child]) => `${JSON.stringify(key)}: ${print(child, depth + 1)}`,
      );
      return printItems("{", items, "}", depth);
    }
    return count(JSON.stringify(item));
  }

  try {
    return print(value, 0);
  } catch (error) {
    if (error instanceof CannotPrintError) {
      return null;
    }
    throw error;
  }
}
