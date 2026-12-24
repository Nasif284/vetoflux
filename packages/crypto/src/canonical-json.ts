// The "u" flag reads a valid pair as one code point, so only unpaired surrogates match.
const LONE_SURROGATE = /\p{Surrogate}/u;

/** RFC 8785 (JCS) text of a parsed JSON value; throws for anything JSON cannot hold. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean") {
    return String(value);
  }
  if (typeof value === "string") {
    return canonicalString(value);
  }
  if (typeof value === "number") {
    return canonicalNumber(value);
  }
  if (Array.isArray(value)) {
    // Array.from visits the holes of a sparse array, which map() would skip.
    return `[${Array.from(value, (item: unknown) => canonicalJson(item)).join(",")}]`;
  }
  if (isPlainObject(value)) {
    return canonicalObject(value);
  }
  // Security: JSON.stringify drops or converts these, so two different values could share a hash.
  throw new TypeError("canonicalJson: the value is not plain JSON");
}

function canonicalString(value: string): string {
  // Security: UTF-8 encoding turns every lone surrogate into U+FFFD, so different texts would match.
  if (LONE_SURROGATE.test(value)) {
    throw new TypeError("canonicalJson: a string contains a lone surrogate");
  }
  return JSON.stringify(value);
}

function canonicalNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new TypeError("canonicalJson: a number is not finite");
  }
  return JSON.stringify(value);
}

function canonicalObject(value: Record<string, unknown>): string {
  // Built as text: a rebuilt object would list integer-like keys such as "9" and "10" first.
  const members = Object.keys(value)
    .sort(compareCodeUnits)
    .map((key) => `${canonicalString(key)}:${canonicalJson(value[key])}`);
  return `{${members.join(",")}}`;
}

// RFC 8785 sorts by UTF-16 code units, as "<" does; localeCompare depends on the locale.
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : 1;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
