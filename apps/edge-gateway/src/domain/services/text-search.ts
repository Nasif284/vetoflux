/** True when any key or string inside a parsed JSON value contains one of the texts. */
export function containsText(value: unknown, ...texts: readonly string[]): boolean {
  // A list of open values, not recursion, so deep nesting cannot overflow the stack.
  const open: unknown[] = [value];
  while (open.length > 0) {
    const next = open.pop();
    if (typeof next === "string") {
      if (texts.some((text) => next.includes(text))) {
        return true;
      }
    } else if (typeof next === "object" && next !== null) {
      for (const [key, member] of Object.entries(next)) {
        open.push(key, member);
      }
    }
  }
  return false;
}
